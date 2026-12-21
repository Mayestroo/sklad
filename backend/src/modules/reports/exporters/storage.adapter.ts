import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';

export interface StoredArtifact {
  storageKey: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * Local-disk storage adapter for report export jobs and archived snapshots.
 * Ready to swap with an S3-compatible adapter behind the same interface (ADR 0031).
 */
@Injectable()
export class ReportStorageAdapter {
  private readonly rootDir: string;

  constructor() {
    this.rootDir = path.resolve(
      process.env.REPORTS_STORAGE_DIR ||
        path.join(process.cwd(), 'storage', 'reports'),
    );
  }

  private resolveSafePath(storageKey: string): string {
    const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      !normalized ||
      normalized.includes('..') ||
      path.isAbsolute(normalized)
    ) {
      throw new Error(`Invalid storage key: ${storageKey}`);
    }
    const resolved = path.resolve(this.rootDir, normalized);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new Error(`Storage path escapes root directory: ${storageKey}`);
    }
    return resolved;
  }

  async put(storageKey: string, content: Buffer): Promise<StoredArtifact> {
    const fullPath = this.resolveSafePath(storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content);
    const sha256 = createHash('sha256').update(content).digest('hex');
    return {
      storageKey,
      sizeBytes: content.byteLength,
      sha256,
    };
  }

  async get(storageKey: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(storageKey);
    return fs.readFile(fullPath);
  }
}
