# Implementation Details

## Server Implementation

### Express Server Setup

The server (`src/server.js`) is built with Express.js and handles both REST and WebSocket connections.

**Key Components**:
- Express app for REST endpoints
- WebSocket server for real-time streaming
- Multer for file upload handling
- Static file serving for the web UI

### REST Endpoint Implementation

```javascript
app.post('/transcribe', upload.single('audio'), async (req, res) => {
  // 1. Validate uploaded file
  // 2. Convert to WAV if needed (WebM → WAV)
  // 3. Call transcribFile with language parameter
  // 4. Cleanup temporary files
  // 5. Return transcription
});
```

**File Conversion**:
- Uses FFmpeg to convert non-WAV formats to WAV
- Target format: 16kHz sample rate, mono channel
- Temporary files are cleaned up after processing

### WebSocket Implementation

**Connection Handling**:
```javascript
wss.on('connection', (ws, req) => {
  // Parse language from query params
  const url = new URL(req.url, 'http://localhost');
  const language = url.searchParams.get('lang') || 'auto';
  
  // Initialize buffer and processing state
  let bufferParts = [];
  let isProcessing = false;
  let processingInterval = null;
  // ...
});
```

**Real-time Processing Logic**:

```mermaid
stateDiagram-v2
    [*] --> Idle: Connection established
    Idle --> Accumulating: First chunk received
    Accumulating --> Processing: 32KB accumulated
    Processing --> Checking: Interval timer (1s)
    Checking --> Processing: 64KB new data available
    Checking --> Checking: Not enough data
    Processing --> Sending: Transcription complete
    Sending --> Checking: Partial sent
    Accumulating --> FinalProcessing: End signal received
    FinalProcessing --> [*]: Final transcription sent
```

**Buffer Management**:
- Chunks are accumulated in `bufferParts` array
- Total bytes tracked in `totalBytes`
- `lastProcessedBytes` tracks how much has been processed
- Snapshots are created for processing to avoid blocking new chunks

**Periodic Processing**:
```javascript
// Start when 32KB accumulated (~1 second)
if (!processingInterval && totalBytes >= 32000) {
  processingInterval = setInterval(async () => {
    // Process if 64KB new data available (~2 seconds)
    if (totalBytes - lastProcessedBytes >= 64000) {
      // Create snapshot, convert to WAV, transcribe
      // Send partial result
      lastProcessedBytes = totalBytes;
    }
  }, 1000);
}
```

## Audio Processing Pipeline

### Format Conversion

**WebM to WAV** (REST API):
```bash
ffmpeg -i input.webm -ar 16000 -ac 1 -f wav -y output.wav
```

**PCM to WAV** (WebSocket API):
```bash
ffmpeg -f s16le -ar 16000 -ac 1 -i input.pcm -ar 16000 -ac 1 -y output.wav
```

**Parameters**:
- `-f s16le`: Signed 16-bit little-endian PCM
- `-ar 16000`: 16kHz sample rate (Whisper requirement)
- `-ac 1`: Mono channel
- `-y`: Overwrite output file

### Audio Buffer Sizes

**Calculations**:
- 16kHz sample rate = 16,000 samples/second
- Int16 = 2 bytes per sample
- 1 second = 16,000 × 2 = 32,000 bytes (32KB)
- 2 seconds = 64,000 bytes (64KB)

**Processing Thresholds**:
- Initial processing: 32KB (1 second)
- Periodic processing: 64KB new data (2 seconds)
- Check interval: 1 second

## Whisper Integration

### Binary Execution

The service uses `whisper-cli` from whisper.cpp:

```javascript
const args = [
  '-m', MODEL_PATH,        // Model file
  '-f', audioPath,         // Audio file
  '-nt',                   // No timestamps
  '-bs', '1',              // Beam size 1 (greedy)
  '-t', '8',               // 8 threads
  '-l', language           // Language code
];
```

### Model Configuration

- **Model**: `ggml-tiny.bin` (Whisper tiny model)
- **Size**: ~77MB
- **Languages**: 99 languages supported
- **Performance**: Optimized for speed over accuracy

### Optimization Parameters

| Parameter | Value | Purpose |
|-----------|-------|---------|
| `-bs` | 1 | Beam size 1 (greedy decoding) - faster inference |
| `-t` | 8 | 8 threads - parallel processing |
| `-nt` | - | No timestamps - faster output parsing |
| `-l` | `auto` or code | Language specification - improves accuracy |

**Trade-offs**:
- Beam size 1: ~5x faster than default (5 beams), slight accuracy loss
- 8 threads: Better CPU utilization, faster processing
- Language specification: Improves accuracy when known

## Frontend Implementation

### Audio Capture (WebSocket Mode)

Uses `AudioContext` API for raw PCM capture:

```javascript
const AudioContext = window.AudioContext || window.webkitAudioContext;
audioContext = new AudioContext({ sampleRate: 16000 });

const source = audioContext.createMediaStreamSource(stream);
processor = audioContext.createScriptProcessor(4096, 1, 1);

processor.onaudioprocess = (e) => {
  const inputData = e.inputBuffer.getChannelData(0);
  
  // Convert Float32 [-1, 1] to Int16
  const buffer = new Int16Array(inputData.length);
  for (let i = 0; i < inputData.length; i++) {
    let s = Math.max(-1, Math.min(1, inputData[i]));
    buffer[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }
  
  ws.send(buffer.buffer);
};
```

**Key Points**:
- Requests 16kHz sample rate (may not be honored by browser)
- Uses `ScriptProcessor` (deprecated but simple)
- Converts Float32 to Int16 before sending
- Buffer size 4096 = ~0.25 seconds at 16kHz

### Audio Capture (REST Mode)

Uses `MediaRecorder` API for WebM format:

```javascript
mediaRecorder = new MediaRecorder(stream, {
  mimeType: 'audio/webm;codecs=opus'
});

mediaRecorder.ondataavailable = (event) => {
  audioChunks.push(event.data);
};

mediaRecorder.onstop = () => {
  const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
  // Send to REST endpoint
};
```

## Error Handling

### File System Errors

- Temporary files are cleaned up in `finally` blocks
- Existence checks before deletion
- Error logging for debugging

### WebSocket Errors

- Connection errors logged
- Processing errors sent to client as JSON
- Buffer state maintained on errors

### Whisper Errors

- `stderr` and `stdout` captured for debugging
- Error messages include command details
- Failures propagate to client

## Performance Considerations

### Memory Management

- Temporary files deleted after processing
- Buffer snapshots prevent memory growth
- WebSocket buffers cleared after final processing

### CPU Usage

- Multi-threading (8 threads) for Whisper
- Periodic processing prevents continuous CPU usage
- Beam size 1 reduces inference time

### Latency

- Real-time processing: ~2-3 seconds delay
- Depends on audio length and CPU speed
- Partial transcriptions improve perceived latency

## Security Considerations

- No authentication implemented
- File upload size not limited (consider adding)
- WebSocket connections not rate-limited
- Temporary files in `/app/uploads` (container-scoped)

## Future Improvements

1. **Audio Worklet**: Replace deprecated `ScriptProcessor` with `AudioWorklet`
2. **Model Selection**: Allow choosing different Whisper models
3. **Streaming Optimization**: Process overlapping windows for smoother updates
4. **Caching**: Cache transcriptions for identical audio
5. **Authentication**: Add API keys or OAuth
6. **Rate Limiting**: Implement per-client rate limits

