# Audio Processing Pipeline

## Overview

The service handles audio in two distinct modes, each with different processing pipelines:

1. **REST API**: Accepts uploaded audio files (WebM, WAV, etc.)
2. **WebSocket API**: Streams raw PCM audio in real-time

## Audio Format Specifications

### Input Formats

#### REST API
- **Supported**: Any format supported by FFmpeg
- **Common**: WebM (from browser MediaRecorder), WAV, MP3
- **Processing**: Automatically converted to WAV if not already WAV

#### WebSocket API
- **Format**: Raw PCM, Signed 16-bit, Little Endian
- **Sample Rate**: 16kHz (16,000 Hz)
- **Channels**: Mono (1 channel)
- **Byte Order**: Little Endian
- **Data Type**: Int16 (2 bytes per sample)

### Output Format

Both APIs produce the same output:
- **Format**: WAV (for Whisper processing)
- **Sample Rate**: 16kHz
- **Channels**: Mono
- **Bit Depth**: 16-bit

## Processing Pipeline Diagrams

### REST API Pipeline

```mermaid
graph LR
    A[Uploaded File<br/>WebM/WAV/MP3] --> B{Is WAV?}
    B -->|Yes| C[Direct to Whisper]
    B -->|No| D[FFmpeg Conversion]
    D --> E[WAV 16kHz Mono]
    E --> C[Whisper Processing]
    C --> F[Transcription Text]
```

**Steps**:
1. File uploaded via `multipart/form-data`
2. Saved to temporary directory by Multer
3. Check file extension
4. If not WAV, convert using FFmpeg
5. Pass WAV file to Whisper
6. Return transcription

### WebSocket API Pipeline

```mermaid
graph LR
    A[Browser<br/>AudioContext] --> B[Float32 Samples<br/>-1.0 to 1.0]
    B --> C[Convert to Int16<br/>-32768 to 32767]
    C --> D[Send PCM Chunks<br/>via WebSocket]
    D --> E[Accumulate in Buffer]
    E --> F{32KB<br/>Accumulated?}
    F -->|Yes| G[Start Periodic Processing]
    F -->|No| E
    G --> H{64KB New<br/>Data?}
    H -->|Yes| I[Snapshot Buffer]
    H -->|No| G
    I --> J[FFmpeg: PCM → WAV]
    J --> K[Whisper Processing]
    K --> L[Partial Transcription]
    L --> M[Send to Client]
    M --> G
    E --> N{End Signal?}
    N -->|Yes| O[Process Full Buffer]
    O --> J
    J --> P[Final Transcription]
```

## Format Conversion Details

### WebM to WAV Conversion

**Command**:
```bash
ffmpeg -i input.webm \
  -ar 16000 \    # Resample to 16kHz
  -ac 1 \        # Convert to mono
  -f wav \       # Output WAV format
  -y \           # Overwrite if exists
  output.wav
```

**Why Needed**:
- WebM is a container format with Opus codec
- Whisper.cpp requires WAV format
- Browser MediaRecorder produces WebM by default

**Processing Time**: Typically < 1 second for short audio files

### PCM to WAV Conversion

**Command**:
```bash
ffmpeg \
  -f s16le \     # Input: Signed 16-bit little-endian
  -ar 16000 \    # Input sample rate: 16kHz
  -ac 1 \        # Input channels: Mono
  -i input.pcm \ # Input file
  -ar 16000 \    # Output sample rate: 16kHz
  -ac 1 \        # Output channels: Mono
  -y \           # Overwrite if exists
  output.wav
```

**Why Needed**:
- Raw PCM has no headers/metadata
- WAV format includes headers that Whisper expects
- FFmpeg wraps PCM data in WAV container

**Processing Time**: Very fast (< 100ms) - just adds headers

## Audio Data Flow

### Browser to Server (WebSocket)

```mermaid
sequenceDiagram
    participant Browser
    participant AudioContext
    participant ScriptProcessor
    participant WebSocket
    participant Server
    
    Browser->>AudioContext: getUserMedia()
    AudioContext->>ScriptProcessor: Audio samples (Float32)
    ScriptProcessor->>ScriptProcessor: Convert Float32 to Int16
    ScriptProcessor->>WebSocket: Send ArrayBuffer (Int16)
    WebSocket->>Server: Binary message (PCM data)
    Server->>Server: Accumulate in buffer
```

**Data Transformation**:
1. **Microphone Input**: Analog audio → Digital samples
2. **AudioContext**: Float32 samples (-1.0 to 1.0)
3. **Conversion**: Float32 → Int16 (-32768 to 32767)
4. **Network**: Int16 bytes sent as binary WebSocket message
5. **Server**: Accumulated in Buffer array

### Conversion Formula

**Float32 to Int16**:
```javascript
// Input: Float32 value in range [-1.0, 1.0]
// Output: Int16 value in range [-32768, 32767]

function float32ToInt16(floatValue) {
  // Clamp to [-1, 1]
  const clamped = Math.max(-1, Math.min(1, floatValue));
  
  // Convert to Int16
  if (clamped < 0) {
    return clamped * 0x8000;  // -32768 to 0
  } else {
    return clamped * 0x7FFF;  // 0 to 32767
  }
}
```

**Int16 to Float32** (for reference):
```javascript
function int16ToFloat32(int16Value) {
  if (int16Value < 0) {
    return int16Value / 0x8000;
  } else {
    return int16Value / 0x7FFF;
  }
}
```

## Buffer Management

### Buffer Accumulation

**Structure**:
```javascript
let bufferParts = [];  // Array of Buffer chunks
let totalBytes = 0;    // Total accumulated bytes
```

**Process**:
1. Each WebSocket message (chunk) is a Buffer
2. Chunks pushed to `bufferParts` array
3. `totalBytes` incremented by chunk length
4. When processing needed, concatenate all chunks: `Buffer.concat(bufferParts)`

### Snapshot Strategy

**Why Snapshots?**:
- Processing takes time (seconds)
- New chunks arrive during processing
- Need to process a consistent state

**Implementation**:
```javascript
// Create snapshot before processing
const snapshotBuffer = Buffer.concat(bufferParts);
const snapshotBytes = totalBytes;

// Process snapshot (async)
await processAudio(snapshotBuffer);

// After processing, update lastProcessedBytes
lastProcessedBytes = snapshotBytes;
```

**Benefits**:
- Consistent audio data for processing
- New chunks continue to accumulate
- No blocking of incoming data

## Sample Rate Handling

### Browser Sample Rate

**Requested**: 16kHz
```javascript
const audioContext = new AudioContext({ sampleRate: 16000 });
```

**Actual**: May vary
- Browsers may not honor requested rate
- Common rates: 44.1kHz, 48kHz, 16kHz
- Depends on hardware and browser

### Resampling

**If browser provides different rate**:
- FFmpeg handles resampling automatically
- `-ar 16000` forces output to 16kHz
- Quality loss is minimal for speech

**Example**:
```bash
# Browser sends 48kHz PCM
ffmpeg -f s16le -ar 48000 -ac 1 -i input.pcm \
  -ar 16000 -ac 1 -y output.wav
# FFmpeg resamples 48kHz → 16kHz
```

## Audio Quality Considerations

### Bit Depth
- **Input**: 16-bit (Int16)
- **Processing**: 16-bit maintained
- **Whisper**: Works with 16-bit audio

### Sample Rate
- **Whisper Requirement**: 16kHz
- **Higher rates**: Downsampled (no quality gain)
- **Lower rates**: Upsampled (may cause artifacts)

### Channel Configuration
- **Whisper Requirement**: Mono
- **Stereo input**: Converted to mono (average or left channel)
- **Multi-channel**: Downmixed to mono

## Performance Metrics

### Conversion Times (Typical)

| Operation | Duration | Notes |
|-----------|---------|-------|
| WebM → WAV (10s audio) | ~500ms | Depends on file size |
| PCM → WAV (10s audio) | ~50ms | Just header addition |
| Whisper (10s audio) | ~5-10s | Depends on CPU |

### Buffer Sizes

| Duration | Bytes (16kHz, 16-bit, mono) |
|---------|------------------------------|
| 0.5 seconds | 16,000 bytes (16KB) |
| 1 second | 32,000 bytes (32KB) |
| 2 seconds | 64,000 bytes (64KB) |
| 5 seconds | 160,000 bytes (160KB) |

### Memory Usage

- **Buffer accumulation**: ~160KB for 5 seconds
- **Temporary files**: ~2x audio size (input + output)
- **Whisper processing**: ~100-200MB (model + buffers)

## Error Handling

### Invalid Audio Format
- FFmpeg detects format automatically
- Unsupported formats return error
- Error propagated to client

### Corrupted Audio Data
- FFmpeg may fail to process
- Whisper may fail to read WAV
- Errors logged and returned to client

### Sample Rate Mismatch
- FFmpeg resamples automatically
- No error, but quality may vary
- Logged for debugging

## Future Improvements

1. **Audio Worklet**: Replace deprecated ScriptProcessor
2. **Adaptive Buffering**: Adjust buffer size based on network latency
3. **Format Detection**: Better handling of unknown formats
4. **Quality Metrics**: Monitor and report audio quality
5. **Compression**: Compress PCM before sending (if bandwidth limited)

