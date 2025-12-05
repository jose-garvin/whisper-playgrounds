# Configuration Parameters

## Server Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8000` | Server port number |

**Example**:
```bash
PORT=9000 docker-compose up
```

## Audio Processing Parameters

### Sample Rate
- **Value**: 16kHz (16,000 Hz)
- **Purpose**: Required by Whisper model
- **Location**: FFmpeg conversion, AudioContext initialization

### Channel Configuration
- **Value**: Mono (1 channel)
- **Purpose**: Whisper processes mono audio
- **Location**: FFmpeg `-ac 1` parameter

### Audio Format (WebSocket)
- **Format**: Raw PCM, Signed 16-bit, Little Endian
- **Sample Rate**: 16kHz
- **Channels**: Mono
- **Location**: Frontend `AudioContext` → `Int16Array` conversion

### Audio Format (REST)
- **Input**: Any FFmpeg-supported format (WebM, MP3, WAV, etc.)
- **Processing**: Converted to WAV (16kHz, mono)
- **Location**: `convertToWav()` function

## Real-time Processing Parameters

### Buffer Thresholds

| Parameter | Value | Calculation | Purpose |
|-----------|-------|-------------|---------|
| Initial Threshold | 32KB | 1 second × 16kHz × 2 bytes | Start processing after 1 second |
| Processing Interval | 64KB | 2 seconds × 16kHz × 2 bytes | Process every 2 seconds of new audio |
| Check Frequency | 1000ms | - | Check for new data every second |

**Formula**: `bytes = seconds × sample_rate × bytes_per_sample × channels`

### Processing Logic

```javascript
// Start periodic processing when 32KB accumulated
if (totalBytes >= 32000) {
  setInterval(() => {
    // Process if 64KB new data available
    if (totalBytes - lastProcessedBytes >= 64000) {
      // Process and send partial transcription
    }
  }, 1000);
}
```

**Tuning Guidelines**:
- **Lower thresholds** (e.g., 16KB, 32KB): More frequent updates, higher CPU usage
- **Higher thresholds** (e.g., 96KB, 128KB): Less frequent updates, lower CPU usage
- **Check frequency**: Lower values (500ms) = more responsive, higher CPU overhead

## Whisper.cpp Parameters

### Model Configuration

| Parameter | Value | Description |
|-----------|-------|-------------|
| Model File | `ggml-tiny.bin` | Whisper tiny model (~77MB) |
| Model Path | `/app/models/ggml-tiny.bin` | Container path |

### Inference Parameters

| Parameter | Flag | Value | Purpose |
|-----------|------|-------|---------|
| Beam Size | `-bs` | `1` | Greedy decoding (faster) |
| Threads | `-t` | `8` | Parallel processing |
| No Timestamps | `-nt` | - | Faster output parsing |
| Language | `-l` | `auto` or code | Language specification |

**Command Example**:
```bash
whisper-cli -m /app/models/ggml-tiny.bin \
  -f audio.wav \
  -nt \
  -bs 1 \
  -t 8 \
  -l es
```

### Performance Impact

| Parameter | Default | Optimized | Speed Gain | Accuracy Impact |
|-----------|---------|-----------|------------|-----------------|
| Beam Size | 5 | 1 | ~5x faster | Slight decrease |
| Threads | 4 | 8 | ~2x faster | None |
| Language | auto | specified | Similar | Improved accuracy |

## FFmpeg Parameters

### WebM to WAV Conversion

```bash
ffmpeg -i input.webm \
  -ar 16000 \    # Sample rate: 16kHz
  -ac 1 \        # Channels: Mono
  -f wav \       # Format: WAV
  -y \           # Overwrite output
  output.wav
```

### PCM to WAV Conversion

```bash
ffmpeg \
  -f s16le \     # Format: Signed 16-bit little-endian
  -ar 16000 \    # Sample rate: 16kHz
  -ac 1 \        # Channels: Mono
  -i input.pcm \ # Input file
  -ar 16000 \    # Output sample rate: 16kHz
  -ac 1 \        # Output channels: Mono
  -y \           # Overwrite output
  output.wav
```

## Docker Configuration

### Container Ports

| Container Port | Host Port | Service |
|---------------|-----------|---------|
| 8000 | 64150 | HTTP/WebSocket server |

**Configuration** (`docker-compose.yml`):
```yaml
ports:
  - "64150:8000"
```

### Volume Mounts

| Host Path | Container Path | Purpose |
|-----------|---------------|---------|
| `./src` | `/app/src` | Hot reload during development |
| `./files` | `/app/files` | Test audio files |
| `/app/node_modules` | (excluded) | Use container dependencies |

### Build Configuration

**Base Image**: `node:22.16.0-bookworm-slim`

**System Dependencies**:
- `build-essential` - C++ compiler
- `cmake` - Build system for whisper.cpp
- `git` - Clone whisper.cpp repository
- `wget` - Download model file
- `ffmpeg` - Audio processing

**Build Steps**:
1. Install Node.js dependencies (pnpm)
2. Clone and build whisper.cpp
3. Download Whisper model
4. Copy source code

## Frontend Configuration

### AudioContext Settings

```javascript
const audioContext = new AudioContext({
  sampleRate: 16000  // Request 16kHz (may not be honored)
});
```

**Note**: Browsers may not honor the requested sample rate. The actual rate may differ, but FFmpeg handles resampling if needed.

### ScriptProcessor Buffer Size

```javascript
processor = audioContext.createScriptProcessor(4096, 1, 1);
```

- **Buffer Size**: 4096 samples
- **Duration**: ~0.25 seconds at 16kHz
- **Input Channels**: 1 (mono)
- **Output Channels**: 1 (mono)

### MediaRecorder Settings (REST Mode)

```javascript
mediaRecorder = new MediaRecorder(stream, {
  mimeType: 'audio/webm;codecs=opus'
});
```

- **Format**: WebM container
- **Codec**: Opus audio codec
- **Chunk Size**: 100ms intervals

## Language Codes

Supported language codes (ISO 639-1):

| Code | Language |
|------|----------|
| `auto` | Auto-detect (default) |
| `en` | English |
| `es` | Spanish |
| `fr` | French |
| `de` | German |
| `it` | Italian |
| `pt` | Portuguese |
| `nl` | Dutch |
| `ja` | Japanese |
| `zh` | Chinese |

**Full List**: See [Whisper.cpp documentation](https://github.com/ggerganov/whisper.cpp) for complete list of 99 supported languages.

## Tuning Recommendations

### For Faster Real-time Updates

```javascript
// In server.js
if (totalBytes >= 16000) {  // Start earlier (0.5s)
  setInterval(() => {
    if (totalBytes - lastProcessedBytes >= 32000) {  // Process every 1s
      // ...
    }
  }, 500);  // Check every 500ms
}
```

**Trade-off**: Higher CPU usage, more frequent processing

### For Lower CPU Usage

```javascript
// In server.js
if (totalBytes >= 64000) {  // Start later (2s)
  setInterval(() => {
    if (totalBytes - lastProcessedBytes >= 128000) {  // Process every 4s
      // ...
    }
  }, 2000);  // Check every 2s
}
```

**Trade-off**: Less frequent updates, lower CPU usage

### For Better Accuracy

```javascript
// In whisper.js
const args = [
  '-m', MODEL_PATH,
  '-f', audioPath,
  '-bs', '5',  // Use default beam size
  '-t', '4',   // Use fewer threads
  '-l', language
];
```

**Trade-off**: Slower processing, better accuracy

