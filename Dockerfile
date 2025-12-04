FROM node:22.16.0-bookworm-slim

RUN apt-get update && apt-get install -y \
    build-essential \
    cmake \
    git \
    wget \
    ca-certificates \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@latest --activate

COPY package.json ./

# RUN pnpm install --frozen-lockfile --prod || pnpm install
RUN pnpm install

# Copy source code
COPY src/ ./src/


RUN git clone https://github.com/ggerganov/whisper.cpp.git && \
    cd whisper.cpp && \
    cmake -B build -DCMAKE_BUILD_TYPE=Release && \
    cmake --build build -j$(nproc) && \
    cp build/bin/whisper-cli whisper-cli && \
    chmod +x whisper-cli

RUN mkdir -p /app/models && \
    wget -O /app/models/ggml-tiny.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin

EXPOSE 8000

CMD ["node", "src/server.js"]