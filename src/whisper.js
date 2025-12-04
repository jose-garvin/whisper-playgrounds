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

export function transcribFile(audioPath) {
    return new Promise((resolve, reject) => {
        const args = ['-m', MODEL_PATH, '-f', audioPath, '-nt'];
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