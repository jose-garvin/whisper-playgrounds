# API Reference

## REST API

### POST /transcribe

Transcribe an audio file using the REST API.

**Request**:
- **Method**: `POST`
- **Content-Type**: `multipart/form-data`
- **Body**:
  - `audio` (file, required): Audio file (WebM, WAV, or other FFmpeg-supported format)
  - `language` (string, optional): Language code (e.g., `es`, `en`, `fr`). Default: `auto` (auto-detect)

**Response**:
```json
{
  "text": "Transcribed text here..."
}
```

**Error Response**:
```json
{
  "error": "Error message"
}
```

**Example**:
```bash
curl -X POST http://localhost:64150/transcribe \
  -F "audio=@recording.webm" \
  -F "language=es"
```

**Supported Languages**:
- `auto` - Auto-detect (default)
- `en` - English
- `es` - Spanish
- `fr` - French
- `de` - German
- `it` - Italian
- `pt` - Portuguese
- `nl` - Dutch
- `ja` - Japanese
- `zh` - Chinese
- (See Whisper.cpp documentation for full list)

### GET /health

Health check endpoint.

**Response**:
```json
{
  "status": "ok",
  "service": "whisper-transcribe"
}
```

### GET /

Serves the web UI for testing transcription endpoints.

## WebSocket API

### Connection

**URL**: `ws://localhost:64150/ws/transcribe?lang=<language>`

**Query Parameters**:
- `lang` (string, optional): Language code. Default: `auto`

**Example**:
```javascript
const ws = new WebSocket('ws://localhost:64150/ws/transcribe?lang=es');
```

### Message Protocol

#### Client → Server

**Audio Data** (Binary):
- Format: Raw PCM, Int16, Little Endian
- Sample Rate: 16kHz
- Channels: Mono (1 channel)
- Send audio chunks as `ArrayBuffer` or `Buffer`

**Control Message** (Text/JSON):
```json
{
  "type": "end"
}
```
Sent when recording is complete to trigger final transcription.

#### Server → Client

**Partial Transcription** (JSON):
```json
{
  "type": "partial",
  "text": "Partial transcription text..."
}
```
Sent periodically during recording (every ~2 seconds of new audio).

**Final Transcription** (JSON):
```json
{
  "type": "final",
  "text": "Complete transcription text..."
}
```
Sent when `{"type": "end"}` is received or connection closes.

**Error** (JSON):
```json
{
  "error": "Error message"
}
```

### WebSocket Example (JavaScript)

```javascript
const ws = new WebSocket('ws://localhost:64150/ws/transcribe?lang=es');

ws.onopen = () => {
  console.log('Connected');
  // Start sending audio chunks
  // audioContext.onaudioprocess sends Int16 PCM data
};

ws.onmessage = (event) => {
  const data = JSON.parse(event.data);
  if (data.type === 'partial') {
    console.log('Partial:', data.text);
  } else if (data.type === 'final') {
    console.log('Final:', data.text);
  }
};

// Send end signal
ws.send(JSON.stringify({ type: 'end' }));
```

## Audio Format Requirements

### REST API
- **Input**: Any format supported by FFmpeg (WebM, MP3, WAV, etc.)
- **Processing**: Automatically converted to WAV (16kHz, mono)
- **Output**: Plain text transcription

### WebSocket API
- **Input**: Raw PCM, Int16, Little Endian, 16kHz, Mono
- **Processing**: Wrapped in WAV container by FFmpeg
- **Output**: Plain text transcription (partial and final)

## Rate Limits

Currently, no rate limiting is implemented. However, consider:
- Each transcription uses CPU resources
- Real-time processing processes chunks every ~2 seconds
- Multiple concurrent connections will share CPU resources

## Error Handling

### Common Errors

1. **No audio file provided** (REST):
   - Status: 400
   - Message: "No audio file provided"

2. **FFmpeg conversion failed**:
   - Status: 500
   - Message: "FFmpeg conversion failed: ..."

3. **Whisper execution error**:
   - Status: 500
   - Message: "Command failed: ..."

4. **WebSocket connection error**:
   - Check that URL path is correct (`/ws/transcribe`)
   - Verify query parameters are properly formatted

