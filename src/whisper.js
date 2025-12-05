import { execFile } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WHISPER_BIN = path.join(__dirname, '..', 'whisper.cpp', 'whisper-cli');
const MODEL_PATH = path.join(__dirname, '..', 'models', 'ggml-tiny.bin');

// Verify binary exists
if (!fs.existsSync(WHISPER_BIN)) {
    console.error(`Whisper binary not found at: ${WHISPER_BIN}`);
}

// Verify model exists
if (!fs.existsSync(MODEL_PATH)) {
    console.error(`Model file not found at: ${MODEL_PATH}`);
}

export function transcribFile(audioPath, options = {}) {
    return new Promise((resolve, reject) => {
        // Get configuration from environment variables with defaults
        const beamSize = process.env.WHISPER_BEAM_SIZE || '1';
        const threads = process.env.WHISPER_THREADS || '8';
        const defaultLanguage = process.env.DEFAULT_LANGUAGE || 'auto';
        
        // -nt: No timestamps (faster output parsing)
        // -bs: Beam size (configurable, default 1 for speed)
        // -t: Number of threads (configurable, default 8)
        const args = ['-m', MODEL_PATH, '-f', audioPath, '-nt', '-bs', beamSize, '-t', threads];
        
        // Add language option if provided (default from env or auto detection)
        if (options.language) {
            args.push('-l', options.language);
        } else {
            args.push('-l', defaultLanguage);
        }

        console.log(`Executing: ${WHISPER_BIN} ${args.join(' ')}`);
        execFile(WHISPER_BIN, args, { maxBuffer: 1024 * 1024 * 20 }, (error, stdout, stderr) => {
            if (error) {
                const errorDetails = stderr ? `\nstderr: ${stderr}` : '';
                const stdoutDetails = stdout ? `\nstdout: ${stdout}` : '';
                const errorMsg = `Command failed: ${error.message}${errorDetails}${stdoutDetails}`;
                console.error('Whisper execution error:', errorMsg);
                reject(new Error(errorMsg));
                return;
            }
            if (stderr && stderr.trim()) {
                console.warn('Whisper stderr:', stderr);
            }
            resolve(stdout.trim());
        });
    });
}