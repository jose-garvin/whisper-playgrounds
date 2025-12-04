import WebSocket from 'ws';
import fs from 'fs';

const ws = new WebSocket('ws://localhost:8000/ws/transcribe');
let receivedResponse = false;

ws.on('open', () => {
    console.log('WebSocket client connected');
    const stream = fs.createReadStream('files/test.wav', { highWaterMark: 4096 });
    let totalSent = 0;
    
    stream.on('data', (chunk) => {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(chunk);
            totalSent += chunk.length;
            console.log(`Sent chunk: ${chunk.length} bytes, total: ${totalSent} bytes`);
        }
    });
    
    stream.on('end', async () => {
        console.log('Audio stream ended, sending end signal');
        // Wait a bit to ensure all chunks are sent, then send end signal
        await new Promise(resolve => setTimeout(resolve, 500));
        
        if (ws.readyState === WebSocket.OPEN) {
            const endMessage = JSON.stringify({ type: 'end' });
            console.log(`Sending end signal: ${endMessage}`);
            // Send as text frame explicitly
            ws.send(endMessage);
            console.log('End signal sent successfully, waiting for response...');
        } else {
            console.error('WebSocket not open, readyState:', ws.readyState);
        }
    });
    
    stream.on('error', (error) => {
        console.error('Stream error:', error);
        if (!receivedResponse) {
            ws.close();
            process.exit(1);
        }
    });
});

ws.on('message', (message) => {
    try {
        const data = JSON.parse(message.toString());
        console.log("Received message:", data);
        receivedResponse = true;
        
        if (data.type === 'final' || data.text) {
            console.log("\n=== TRANSCRIPTION RESULT ===");
            console.log(data.text || data.error);
            console.log("============================\n");
            // Close connection after receiving final result
            setTimeout(() => {
                ws.close();
                process.exit(0);
            }, 100);
        }
    } catch (error) {
        console.log("Received raw:", message.toString());
    }
});

ws.on('close', () => {
    console.log('WebSocket connection closed');
    if (!receivedResponse) {
        console.log('Warning: Connection closed without receiving response');
    }
    process.exit(receivedResponse ? 0 : 1);
});

ws.on('error', (error) => {
    console.error('WebSocket error:', error);
    process.exit(1);
});

// Keep process alive
process.stdin.resume();
