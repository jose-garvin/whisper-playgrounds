# Architecture Overview

## System Architecture

```mermaid
graph TB
    subgraph "Client Browser"
        UI[Web UI<br/>index.html]
        AC[AudioContext<br/>PCM Capture]
        MR[MediaRecorder<br/>WebM for REST]
    end
    
    subgraph "Docker Container"
        subgraph "Node.js Server"
            EX[Express Server<br/>Port 8000]
            WS[WebSocket Server<br/>/ws/transcribe]
            REST[REST Endpoint<br/>POST /transcribe]
        end
        
        subgraph "Audio Processing"
            FF[FFmpeg<br/>Format Conversion]
            PCM[PCM Buffer<br/>WebSocket Mode]
            WAV[WAV Files<br/>Temporary Storage]
        end
        
        subgraph "Whisper Engine"
            WC[whisper-cli<br/>Binary]
            MODEL[ggml-tiny.bin<br/>Model File]
        end
    end
    
    UI -->|WebSocket| WS
    UI -->|REST POST| REST
    AC -->|Raw PCM Int16| WS
    MR -->|WebM Blob| REST
    
    WS --> PCM
    REST --> FF
    PCM --> FF
    FF --> WAV
    WAV --> WC
    WC --> MODEL
    WC -->|Transcription| WS
    WC -->|Transcription| REST
```

## Component Interaction Flow

### REST API Flow

```mermaid
sequenceDiagram
    participant Browser
    participant Express
    participant Multer
    participant FFmpeg
    participant Whisper
    participant Browser
    
    Browser->>Express: POST /transcribe<br/>(audio file + language)
    Express->>Multer: Save uploaded file
    Multer-->>Express: File path
    
    alt File is not WAV
        Express->>FFmpeg: Convert to WAV<br/>(16kHz, mono)
        FFmpeg-->>Express: WAV file path
    end
    
    Express->>Whisper: transcribeFile(audioPath, {language})
    Whisper->>Whisper: Execute whisper-cli<br/>with language flag
    Whisper-->>Express: Transcription text
    
    Express->>Express: Cleanup temp files
    Express-->>Browser: JSON {text: "..."}
```

### WebSocket Real-time Flow

```mermaid
sequenceDiagram
    participant Browser
    participant WebSocket
    participant Buffer
    participant Interval
    participant FFmpeg
    participant Whisper
    participant Browser
    
    Browser->>WebSocket: Connect<br/>?lang=es
    Browser->>WebSocket: Send PCM chunks<br/>(Int16, 16kHz)
    
    WebSocket->>Buffer: Accumulate chunks
    
    Note over Buffer: When 32KB accumulated<br/>(~1 second)
    Buffer->>Interval: Start periodic processing
    
    loop Every 1 second
        alt 64KB new data available
            Interval->>Buffer: Snapshot current buffer
            Buffer->>FFmpeg: Convert PCM to WAV
            FFmpeg-->>Interval: WAV file
            Interval->>Whisper: transcribeFile(wav, {language})
            Whisper-->>Interval: Partial transcription
            Interval->>Browser: Send {type: "partial", text: "..."}
        end
    end
    
    Browser->>WebSocket: Send {type: "end"}
    WebSocket->>Buffer: Process final audio
    Buffer->>FFmpeg: Convert full buffer to WAV
    FFmpeg-->>WebSocket: WAV file
    WebSocket->>Whisper: transcribeFile(wav, {language})
    Whisper-->>WebSocket: Final transcription
    WebSocket-->>Browser: Send {type: "final", text: "..."}
```

## Data Flow Architecture

```mermaid
graph LR
    subgraph "Input Formats"
        WEBM[WebM<br/>MediaRecorder]
        PCM[Raw PCM<br/>Int16, 16kHz]
    end
    
    subgraph "Processing Pipeline"
        CONV[FFmpeg<br/>Conversion]
        WAV[WAV Format<br/>16kHz, Mono]
    end
    
    subgraph "Whisper Processing"
        WHISPER[whisper-cli<br/>-bs 1 -t 8 -l lang]
        TEXT[Transcription Text]
    end
    
    WEBM -->|REST API| CONV
    PCM -->|WebSocket| CONV
    CONV --> WAV
    WAV --> WHISPER
    WHISPER --> TEXT
```

## Directory Structure

```
whisper-transcribe/
├── src/
│   ├── server.js          # Express + WebSocket server
│   ├── whisper.js         # Whisper.cpp wrapper
│   ├── ws-client.js       # Test WebSocket client
│   └── public/
│       └── index.html     # Web UI
├── files/                 # Test audio files
├── docs/                  # Documentation
├── Dockerfile             # Container build
├── docker-compose.yml     # Container orchestration
└── Makefile              # Convenience commands
```

## Key Design Decisions

### 1. **Dual Audio Path Strategy**

- **REST API**: Uses `MediaRecorder` to capture WebM format, which is then converted to WAV
- **WebSocket API**: Uses `AudioContext` to capture raw PCM (Int16), enabling real-time streaming

**Rationale**: WebM chunks are not valid files individually, only when concatenated. For real-time processing, we need a format that can be processed incrementally (raw PCM).

### 2. **Periodic Processing for Real-time**

The WebSocket implementation uses a sliding window approach:
- Accumulates audio chunks in a buffer
- Processes snapshots every ~2 seconds (64KB of new audio)
- Sends partial transcriptions to client

**Parameters**:
- Initial threshold: 32KB (~1 second)
- Processing interval: 64KB new data (~2 seconds)
- Check frequency: Every 1 second

### 3. **Language Parameter**

Both REST and WebSocket support language specification:
- **REST**: `language` field in form data
- **WebSocket**: `lang` query parameter in connection URL

This improves accuracy by telling Whisper the expected language instead of relying solely on auto-detection.

### 4. **Optimized Whisper Inference**

The service uses optimized parameters for speed:
- `-bs 1`: Beam size 1 (greedy decoding, faster)
- `-t 8`: 8 threads (parallel processing)
- `-nt`: No timestamps (faster output parsing)

These settings prioritize speed over maximum accuracy, suitable for real-time applications.

