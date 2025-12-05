import express from 'express';
import multer from 'multer';
import { WebSocketServer } from 'ws';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { transcribFile } from './whisper.js';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 8000;

// WebSocket real-time processing configuration
const WS_INITIAL_THRESHOLD = parseInt(process.env.WS_INITIAL_THRESHOLD || '32000', 10);
const WS_PROCESSING_THRESHOLD = parseInt(process.env.WS_PROCESSING_THRESHOLD || '64000', 10);
const WS_CHECK_INTERVAL = parseInt(process.env.WS_CHECK_INTERVAL || '1000', 10);

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Ensure uploads directory exists
fs.mkdirSync('uploads', { recursive: true });
const upload = multer({ dest: 'uploads/' });

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'whisper-transcribe' });
});

// Serve UI at root
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Convert audio file to WAV format using ffmpeg
async function convertToWav(inputPath, outputPath) {
    try {
        await execFileAsync('ffmpeg', [
            '-i', inputPath,
            '-ar', '16000',  // Sample rate 16kHz
            '-ac', '1',      // Mono channel
            '-f', 'wav',     // WAV format
            '-y',            // Overwrite output file
            outputPath
        ]);
        return outputPath;
    } catch (error) {
        throw new Error(`FFmpeg conversion failed: ${error.message}`);
    }
}

// Helper to convert Raw PCM to WAV using ffmpeg
function convertPcmToWav(inputPath, outputPath) {
    return new Promise((resolve, reject) => {
        // Whisper.cpp expects 16kHz WAV
        // Input is raw PCM s16le 16000Hz mono
        const command = `ffmpeg -f s16le -ar 16000 -ac 1 -i ${inputPath} -ar 16000 -ac 1 -y ${outputPath}`;
        execFileAsync('ffmpeg', [
            '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', inputPath,
            '-ar', '16000', '-ac', '1', '-y', outputPath
        ]).then(() => resolve(outputPath)).catch(err => {
            console.error(`FFmpeg PCM conversion error: ${err.message}`);
            reject(err);
        });
    });
}

app.post('/transcribe', upload.single('audio'), async (req, res) => {
    let convertedFile = null;
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No audio file provided' });
        }

        // Convert to WAV if needed (WebM from browser needs conversion)
        const inputExt = path.extname(req.file.originalname || req.file.path).toLowerCase();
        let audioPath = req.file.path;

        if (inputExt !== '.wav') {
            convertedFile = path.join('uploads', `converted-${Date.now()}.wav`);
            await convertToWav(req.file.path, convertedFile);
            audioPath = convertedFile;
        }

        const language = req.body.language || process.env.DEFAULT_LANGUAGE || 'auto';
        const text = await transcribFile(audioPath, { language });
        
        // Cleanup
        fs.unlinkSync(req.file.path);
        if (convertedFile && fs.existsSync(convertedFile)) {
            fs.unlinkSync(convertedFile);
        }
        
        res.json({ text });
    } catch (error) {
        console.error("Transcribe file error", error);
        // Cleanup on error
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        if (convertedFile && fs.existsSync(convertedFile)) {
            fs.unlinkSync(convertedFile);
        }
        res.status(500).json({ error: error.message });
    }
});


const wss = new WebSocketServer({ noServer: true });

wss.on('connection', (ws, req) => {
    console.log('WebSocket client connected');
    
    // Parse query params for language
    const url = new URL(req.url, 'http://localhost');
        const language = url.searchParams.get('lang') || process.env.DEFAULT_LANGUAGE || 'auto';
    console.log(`WebSocket initialized with language: ${language}`);

    let bufferParts = [];
    let isProcessing = false;
    let totalBytes = 0;
    let processingInterval = null;
    let lastProcessedBytes = 0;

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
        const audioBuffer = Buffer.concat(bufferParts);
        let convertedFile = null; 

        console.log(`Processing final audio: ${audioBuffer.length} bytes`);
        
        // Save as Raw PCM
        const tempFile = path.join('uploads', `final-${Date.now()}.pcm`);
        
        try {
            fs.mkdirSync('uploads', { recursive: true });
            fs.writeFileSync(tempFile, audioBuffer);
            
            // Convert Raw PCM to WAV
            convertedFile = path.join('uploads', `final-converted-${Date.now()}.wav`);
            console.log(`Wrapping Final PCM to WAV: ${tempFile} -> ${convertedFile}`);
            await convertPcmToWav(tempFile, convertedFile);
            const audioPath = convertedFile;
            
            console.log(`Transcribing file: ${audioPath} (lang: ${language})`);
            const text = await transcribFile(audioPath, { language });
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
            if (convertedFile && fs.existsSync(convertedFile)) {
                fs.unlinkSync(convertedFile);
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
        
        // Process audio periodically for real-time transcription
        // Start processing when we have enough data (configurable via WS_INITIAL_THRESHOLD)
        if (!processingInterval && totalBytes >= WS_INITIAL_THRESHOLD) {
            console.log(`Starting periodic processing for real-time transcription (threshold: ${WS_INITIAL_THRESHOLD} bytes)`);
            processingInterval = setInterval(async () => {
                // Only process if we have new data and not already processing
                // Process when enough new audio accumulated (configurable via WS_PROCESSING_THRESHOLD)
                if (bufferParts.length > 0 && !isProcessing && totalBytes - lastProcessedBytes >= WS_PROCESSING_THRESHOLD) {
                    console.log(`Processing partial audio: ${totalBytes - lastProcessedBytes} new bytes (total: ${totalBytes})`);
                    
                    // Create a snapshot of current buffer for processing
                    const snapshotBuffer = Buffer.concat(bufferParts);
                    const tempFile = path.join('uploads', `partial-${Date.now()}.pcm`);
                    let wavFile = null;
                    
                    try {
                        fs.mkdirSync('uploads', { recursive: true });
                        fs.writeFileSync(tempFile, snapshotBuffer);
                        
                        // Convert raw PCM to WAV for Whisper
                        // Input: -f s16le (signed 16-bit little endian) -ar 16000 (16k sample rate) -ac 1 (mono)
                        wavFile = path.join('uploads', `partial-converted-${Date.now()}.wav`);
                        console.log(`Wrapping PCM to WAV: ${tempFile} -> ${wavFile}`);
                        await convertPcmToWav(tempFile, wavFile);
                        
                        const text = await transcribFile(wavFile);
                        
                        if (text && text.trim()) {
                            console.log(`Sending partial transcription: ${text.substring(0, 50)}...`);
                            ws.send(JSON.stringify({ 
                                type: 'partial',
                                text 
                            }));
                        }
                        
                        lastProcessedBytes = totalBytes;
                        
                        // Cleanup
                        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
                        if (wavFile && fs.existsSync(wavFile)) fs.unlinkSync(wavFile);
                        
                    } catch (error) {
                        console.error('Error processing partial audio:', error);
                        // Cleanup on error
                        if (fs.existsSync(tempFile)) try { fs.unlinkSync(tempFile); } catch(e){}
                        if (wavFile && fs.existsSync(wavFile)) try { fs.unlinkSync(wavFile); } catch(e){}
                    }
                }
            }, WS_CHECK_INTERVAL);
        }
    });

    ws.on('close', async () => {
        console.log('WebSocket client disconnected');
        // Clear processing interval
        if (processingInterval) {
            clearInterval(processingInterval);
            processingInterval = null;
        }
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
    // Check if the path starts with /ws/transcribe (ignoring query params)
    const pathname = request.url.split('?')[0];
    
    if (pathname === '/ws/transcribe') {
        wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request);
        });
    } else {
        socket.destroy();
    }
});