# Whisper Transcription Service - Documentation

This directory contains comprehensive documentation for the Whisper Transcription Service.

## Documentation Index

- **[Architecture Overview](./architecture.md)** - System architecture, components, and design decisions
- **[API Reference](./api-reference.md)** - REST and WebSocket API endpoints
- **[Implementation Details](./implementation.md)** - Technical implementation details and code structure
- **[Configuration](./configuration.md)** - Configuration parameters and tuning options
- **[Audio Processing](./audio-processing.md)** - Audio format handling and conversion pipeline

## Quick Start

The service provides two main interfaces for audio transcription:

1. **REST API** - Upload audio file and receive transcription
2. **WebSocket API** - Stream audio in real-time and receive partial transcriptions

Both interfaces support language selection to improve transcription accuracy.

## Key Features

- ✅ Real-time transcription via WebSocket
- ✅ Batch transcription via REST API
- ✅ Language selection (auto-detect or specify)
- ✅ Multiple audio format support (WebM, WAV)
- ✅ Raw PCM streaming for low-latency real-time processing
- ✅ Optimized Whisper.cpp inference (beam size 1, multi-threading)

## Technology Stack

- **Backend**: Node.js 22, Express.js
- **Transcription Engine**: whisper.cpp (C++ implementation)
- **Model**: ggml-tiny.bin (Whisper tiny model)
- **Audio Processing**: FFmpeg
- **Containerization**: Docker, Docker Compose
- **Package Manager**: pnpm

