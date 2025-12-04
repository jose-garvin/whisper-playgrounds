import express from 'express';
import multer from 'multer';
import { WebSocketServer } from 'ws';
import fs from 'fs';
import path from 'path';
import { transcribFile } from './whisper.js';

const app = express();
const PORT = process.env.PORT || 8000;

// Ensure uploads directory exists
fs.mkdirSync('uploads', { recursive: true });
const upload = multer({ dest: 'uploads/' });

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'whisper-transcribe' });
});

app.post('/transcribe', upload.single('audio'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No audio file provided' });
        }
        const text = await transcribFile(req.file.path);
        fs.unlinkSync(req.file.path);
        res.json({ text });
    } catch (error) {
        console.error("Transcribe file error", error);
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        res.status(500).json({ error: error.message });
    }
});


const wss = new WebSocketServer({ noServer: true });

wss.on('connection', (ws) => {
    console.log('WebSocket client connected');
    let bufferParts = [];
    let isProcessing = false;
    let totalBytes = 0;

    const processAudio = async (isFinal = false) => {
        if (isProcessing) {
            console.log('Already processing, skipping...');
            return;
        }
        
        if (bufferParts.length === 0) {
            console.log('No audio data to process');
            return;
        }

        isProcessing = true;
        const tempFile = path.join('uploads', `temp-${Date.now()}.wav`);
        const audioBuffer = Buffer.concat(bufferParts);
        
        console.log(`Processing audio: ${audioBuffer.length} bytes, isFinal: ${isFinal}`);
        
        try {
            fs.mkdirSync('uploads', { recursive: true });
            fs.writeFileSync(tempFile, audioBuffer);
            
            console.log(`Transcribing file: ${tempFile}`);
            const text = await transcribFile(tempFile);
            console.log(`Transcription complete, sending result`);
            
            ws.send(JSON.stringify({ 
                type: isFinal ? 'final' : 'partial',
                text 
            }));
        } catch (error) {
            console.error("Transcribe file error", error);
            ws.send(JSON.stringify({ error: error.message }));
        } finally {
            if (fs.existsSync(tempFile)) {
                fs.unlinkSync(tempFile);
            }
            if (isFinal) {
                bufferParts = [];
                totalBytes = 0;
            }
            isProcessing = false;
        }
    };

    ws.on('message', async (chunk) => {
        // Check if it's a string message (control message)
        if (typeof chunk === 'string') {
            console.log(`Received string message (${chunk.length} chars):`, chunk);
            try {
                const msg = JSON.parse(chunk);
                console.log('Parsed control message:', msg);
                if (msg.type === 'end') {
                    console.log('End signal received, processing audio...');
                    await processAudio(true);
                    return;
                }
            } catch (e) {
                console.log('Received string message (not JSON):', chunk);
            }
            return;
        }
        
        // Check if it's a small Buffer that might be a JSON control message
        // Control messages are typically small (< 100 bytes)
        // IMPORTANT: Check this BEFORE adding to buffer
        if (Buffer.isBuffer(chunk) && chunk.length < 100) {
            const str = chunk.toString('utf8').trim();
            console.log(`Received small buffer (${chunk.length} bytes), checking if JSON:`, str);
            
            // First check if it looks like JSON (starts with { and ends with })
            if (str.startsWith('{') && str.endsWith('}')) {
                try {
                    const msg = JSON.parse(str);
                    console.log('✓ Received control message (from Buffer):', msg);
                    if (msg.type === 'end') {
                        console.log('✓✓✓ End signal received, processing audio...');
                        await processAudio(true);
                        return; // IMPORTANT: Don't add to buffer
                    }
                } catch (e) {
                    console.log('Not a valid JSON message, treating as audio data:', e.message);
                }
            } else {
                console.log('Small buffer does not look like JSON (no { or }), treating as audio');
            }
        }
        
        // It's audio data, add to buffer
        bufferParts.push(chunk);
        totalBytes += chunk.length;
        console.log(`Received chunk: ${chunk.length} bytes, total: ${totalBytes} bytes`);
    });

    ws.on('close', async () => {
        console.log('WebSocket client disconnected');
        // Process any remaining audio when connection closes
        if (bufferParts.length > 0 && !isProcessing) {
            console.log('Processing remaining audio on close...');
            await processAudio(true);
        }
    });
});

const server = app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});

server.on('upgrade', (request, socket, head) => {
    if (request.url === '/ws/transcribe') {
        wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request);
        });
    } else {
        socket.destroy();
    }
});