# Whisper Transcription API

A Node.js API service for audio transcription using OpenAI's Whisper model via [whisper.cpp](https://github.com/ggerganov/whisper.cpp). This service provides both REST and WebSocket endpoints for transcribing audio files in real-time.

## Features

- 🎤 **REST API** - Upload audio files via HTTP POST for transcription
- 🔌 **WebSocket API** - Stream audio data in real-time for live transcription
- 🐳 **Docker Support** - Fully containerized with Docker and Docker Compose
- ⚡ **Fast Processing** - Uses optimized whisper.cpp for efficient transcription
- 📦 **Pre-configured Model** - Includes ggml-tiny model for quick setup

## Requirements

- Docker and Docker Compose
- Make (optional, for convenience commands)
- Audio file in WAV format for testing

## Configuration

The service uses environment variables for configuration. Copy `.env.example` to `.env` and adjust as needed:

```bash
cp .env.example .env
```

**Key Configuration Variables**:
- `HOST_PORT`: External port for accessing the service (default: `64150`)
- `PORT`: Internal container port (default: `8000`)
- `WHISPER_BEAM_SIZE`: Beam size for Whisper inference (default: `1` for speed)
- `WHISPER_THREADS`: Number of threads for Whisper processing (default: `8`)
- `DEFAULT_LANGUAGE`: Default language for transcription (default: `auto`)
- `WS_INITIAL_THRESHOLD`: Bytes to accumulate before starting real-time processing (default: `32000` = ~1 second)
- `WS_PROCESSING_THRESHOLD`: Bytes of new data required to trigger processing (default: `64000` = ~2 seconds)
- `WS_CHECK_INTERVAL`: Milliseconds between checks for new data (default: `1000`)

See `.env.example` for all available options and their descriptions.

## Quick Start

### Using Docker Compose (Recommended)

```bash
# Copy environment file (optional, uses defaults if not present)
cp .env.example .env

# Build and start the service
docker-compose up --build

# The service will be available at http://localhost:64150 (or your configured HOST_PORT)
```

### Using Make Commands

```bash
# Build the Docker image
make build

# Run the container
make run

# View logs
make logs

# Stop the container
make stop

# Remove container and image
make clean
```

## API Endpoints

### Health Check

```bash
GET /health
```

Returns the service status.

**Response:**
```json
{
  "status": "ok",
  "service": "whisper-transcribe"
}
```

### REST Transcription

```bash
POST /transcribe
Content-Type: multipart/form-data
```

Upload an audio file for transcription.

**Request:**
- Field name: `audio`
- File format: WAV, MP3, OGG, FLAC

**Example:**
```bash
curl -X POST http://localhost:8000/transcribe \
  -F "audio=@files/test.wav"
```

**Response:**
```json
{
  "text": "Transcribed text from the audio file"
}
```

### WebSocket Transcription

```bash
WS /ws/transcribe
```

Stream audio data in real-time for transcription.

**Connection:**
```javascript
const ws = new WebSocket('ws://localhost:8000/ws/transcribe');
```

**Protocol:**
1. Connect to the WebSocket endpoint
2. Send audio data as binary chunks
3. Send end signal: `{"type":"end"}` when finished
4. Receive transcription result

**Example Client:**
```javascript
import WebSocket from 'ws';
import fs from 'fs';

const ws = new WebSocket('ws://localhost:8000/ws/transcribe');

ws.on('open', () => {
  const stream = fs.createReadStream('files/test.wav', { highWaterMark: 4096 });
  
  stream.on('data', (chunk) => {
    ws.send(chunk);
  });
  
  stream.on('end', () => {
    ws.send(JSON.stringify({ type: 'end' }));
  });
});

ws.on('message', (message) => {
  const data = JSON.parse(message.toString());
  console.log('Transcription:', data.text);
});
```

**Response Format:**
```json
{
  "type": "final",
  "text": "Transcribed text from the audio stream"
}
```

## Testing

### REST API Test

Test the REST endpoint with an audio file:

```bash
make test-rest
```

Or manually:
```bash
curl -X POST http://localhost:8000/transcribe \
  -F "audio=@files/test.wav"
```

**Requirements:**
- A file named `test.wav` must exist in the `files/` directory
- The container must be running

### WebSocket Test

Test the WebSocket endpoint:

```bash
make test-ws
```

This will:
1. Connect to the WebSocket endpoint
2. Stream the `test.wav` file
3. Send the end signal
4. Display the transcription result

**Requirements:**
- A file named `test.wav` must exist in the `files/` directory
- The container must be running

## Project Structure

```
whisper-transcribe/
├── Dockerfile              # Docker image configuration
├── docker-compose.yml     # Docker Compose configuration
├── Makefile               # Convenience commands
├── package.json           # Node.js dependencies
├── src/                   # Source code directory
│   ├── server.js          # Express server and WebSocket handler
│   ├── whisper.js         # Whisper transcription wrapper
│   └── ws-client.js       # WebSocket test client
└── files/                 # Test files directory
    └── test.wav           # Test audio file (not included in repo)
```

## Make Commands

| Command | Description |
|---------|-------------|
| `make build` | Build the Docker image |
| `make run` | Run the container |
| `make logs` | View container logs (follow mode) |
| `make stop` | Stop the container |
| `make remove` | Remove the container |
| `make remove-image` | Remove the Docker image |
| `make remove-all` | Stop and remove container and image |
| `make rebuild` | Rebuild the image without cache |
| `make test-rest` | Test REST API endpoint |
| `make test-ws` | Test WebSocket endpoint |
| `make clean` | Stop container and remove image |
| `make sh` | Enter the container shell |

## Configuration

### Environment Variables

- `PORT` - Server port (default: 8000)

### Model Configuration

The service uses the `ggml-tiny.bin` model by default. To use a different model:

1. Download the model file
2. Place it in the `models/` directory inside the container
3. Update `src/whisper.js` to point to the new model path

Available models:
- `ggml-tiny.bin` (75 MB) - Fastest, least accurate
- `ggml-base.bin` (142 MB) - Balanced
- `ggml-small.bin` (466 MB) - Better accuracy
- `ggml-medium.bin` (1.5 GB) - High accuracy
- `ggml-large.bin` (2.9 GB) - Best accuracy

## Development

### Local Development (without Docker)

```bash
# Install dependencies
pnpm install

# Ensure whisper.cpp is compiled
# The Dockerfile shows the compilation process

# Run the server
cd src
node server.js
```

**Note:** For local development, you'll need to:
- Compile whisper.cpp manually
- Download the model file to `models/` directory
- Adjust paths in `whisper.js` if needed

### Hot Reload Development

The project is configured with Docker volumes for hot reload during development. Changes to files in the `src/` directory are automatically reflected in the container without needing to rebuild:

```bash
# Start the container with volumes mounted
docker-compose up -d

# Edit files in src/ directory
# Changes are automatically available in the container
# Just restart the Node.js process if needed
docker-compose restart
```

**Mounted Volumes:**
- `./src` → `/app/src` (source code)
- `./files` → `/app/files` (test files)

### Rebuilding the Image

Rebuild is only needed when:
- Changing `Dockerfile`
- Adding/removing dependencies in `package.json`
- Changing build-time configuration

```bash
make rebuild
make run
# Or with docker-compose:
docker-compose up --build
```

## Troubleshooting

### Container won't start

- Check if port 8000 is already in use
- Verify Docker is running
- Check logs: `make logs`

### Transcription fails

- Ensure the audio file is in a supported format (WAV, MP3, OGG, FLAC)
- Check that the model file exists: `docker exec whisper-node-container ls -la /app/models/`
- Verify whisper-cli binary exists: `docker exec whisper-node-container ls -la /app/whisper.cpp/whisper-cli`

### WebSocket not working

- Verify the WebSocket endpoint URL: `ws://localhost:8000/ws/transcribe`
- Check that you're sending the end signal: `{"type":"end"}`
- Ensure the connection stays open until receiving the response

## License

This project uses:
- [whisper.cpp](https://github.com/ggerganov/whisper.cpp) - MIT License
- OpenAI Whisper models - Apache 2.0 License

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

