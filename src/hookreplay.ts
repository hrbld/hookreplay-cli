import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { canonicalBody, signPayload } from './hmac.ts';

const DEFAULT_URL = 'http://127.0.0.1:8080/webhook';
const DEFAULT_HEADER = 'x-hook-signature';

const USAGE = `Usage: hookreplay events.jsonl [options]

Options:
  --url <url>          endpoint to receive events (default: ${DEFAULT_URL})
  --secret-env <name>  env var holding the HMAC secret (default: HOOK_SECRET)
  --header <name>      signature header (default: ${DEFAULT_HEADER})
  --delay <ms>         wait between events (default: 0)
  --timeout <ms>       per-request timeout (default: 5000)
  --dry-run            print signatures without sending
  --verbose            log successful sends
  -h, --help           show this help`;

interface Options {
  file: string;
  url: string;
  secretEnv: string;
  header: string;
  delayMs: number;
  timeoutMs: number;
  dryRun: boolean;
  verbose: boolean;
}

export interface ReplayEvent {
  id: string;
  body: string;
  headers: Record<string, string>;
}

class UsageError extends Error {}

function readValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (value === undefined || value.startsWith('-')) {
    throw new UsageError(`${flag} needs a value`);
  }
  return value;
}

function parseNonNegative(value: string, flag: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0 || String(parsed) !== value) {
    throw new UsageError(`${flag} must be a non-negative integer`);
  }
  return parsed;
}

export function parseArgs(argv: string[]): Options | null {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return null;
  }

  let file = '';
  let url = DEFAULT_URL;
  let secretEnv = 'HOOK_SECRET';
  let header = DEFAULT_HEADER;
  let delayMs = 0;
  let timeoutMs = 5000;
  let dryRun = false;
  let verbose = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === '--url') {
      url = readValue(argv, ++i, arg);
      continue;
    }
    if (arg === '--secret-env') {
      secretEnv = readValue(argv, ++i, arg);
      continue;
    }
    if (arg === '--header') {
      header = readValue(argv, ++i, arg);
      continue;
    }
    if (arg === '--delay') {
      delayMs = parseNonNegative(readValue(argv, ++i, arg), arg);
      continue;
    }
    if (arg === '--timeout') {
      timeoutMs = parseNonNegative(readValue(argv, ++i, arg), arg);
      continue;
    }
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--verbose') {
      verbose = true;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new UsageError(`unknown option ${arg}`);
    }
    if (file !== '') {
      throw new UsageError('only one events file is supported');
    }
    file = arg;
  }

  if (file === '') {
    throw new UsageError('missing events file');
  }

  return { file, url, secretEnv, header, delayMs, timeoutMs, dryRun, verbose };
}

function normalizeHeaders(input: unknown): Record<string, string> {
  const headers: Record<string, string> = {};
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return headers;
  }
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (typeof value === 'string') {
      headers[key.toLowerCase()] = value;
    }
  }
  return headers;
}

export function parseEventLine(line: string, lineNumber: number): ReplayEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error(`line ${lineNumber}: invalid JSON`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`line ${lineNumber}: expected a JSON object`);
  }
  const record = parsed as Record<string, unknown>;
  const rawBody = record.body ?? record.payload ?? record;
  const body = typeof rawBody === 'string' ? rawBody : canonicalBody(rawBody);
  const id = typeof record.id === 'string' ? record.id : `event-${lineNumber}`;
  return { id, body, headers: normalizeHeaders(record.headers) };
}

async function loadEvents(file: string): Promise<ReplayEvent[]> {
  const text = await readFile(file, 'utf8');
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  return lines.map((line, index) => parseEventLine(line, index + 1));
}

async function sendEvent(event: ReplayEvent, signature: string, options: Options): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const response = await fetch(options.url, {
      method: 'POST',
      headers: {
        'content-type': event.headers['content-type'] ?? 'application/json',
        ...event.headers,
        [options.header]: signature,
      },
      body: event.body,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`event ${event.id}: HTTP ${response.status}`);
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`event ${event.id}: timed out after ${options.timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  let options: Options | null;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);
      console.error(USAGE);
      return 2;
    }
    throw error;
  }
  if (options === null) return 0;

  const secret = process.env[options.secretEnv] ?? '';
  if (secret === '') {
    console.error(`environment variable ${options.secretEnv} is not set`);
    return 2;
  }

  try {
    const events = await loadEvents(options.file);
    if (events.length === 0) {
      throw new Error('no events found');
    }
    for (let index = 0; index < events.length; index += 1) {
      const event = events[index];
      if (event === undefined) continue;
      const signature = signPayload(secret, event.body);
      if (options.dryRun) {
        console.log(`${event.id}\t${signature}\t${event.body}`);
      } else {
        await sendEvent(event, signature, options);
        if (options.verbose) console.log(`sent ${event.id}`);
      }
      if (index < events.length - 1 && options.delayMs > 0) {
        await sleep(options.delayMs);
      }
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().then((code) => {
    process.exitCode = code;
  });
}
