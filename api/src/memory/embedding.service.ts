import { Injectable, OnModuleInit } from '@nestjs/common';
import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import * as path from 'node:path';

const MODEL = 'onnx-community/embeddinggemma-300m-ONNX';
const PRECISION = 'q4';

/** Steht an jedem gespeicherten Vektor. Ändert sich der Wert, werden alle Vektoren neu berechnet. */
export const VECTOR_MODEL = `${MODEL}@${PRECISION}`;

/** Läuft vollständig auf diesem Server und dient nur der Suche. Text verlässt den Server dafür nicht. */
@Injectable()
export class EmbeddingService implements OnModuleInit {
  private model?: Promise<FeatureExtractionPipeline>;

  async onModuleInit() {
    await this.load();
  }

  private load(): Promise<FeatureExtractionPipeline> {
    if (this.model) return this.model;
    env.cacheDir = process.env.MODEL_DIR ?? path.resolve(process.cwd(), 'data/models');
    this.model = pipeline('feature-extraction', MODEL, {
      dtype: PRECISION,
      // Ohne Arena bleibt der Speicherbedarf bei rund 600 MB statt über 1,5 GB.
      session_options: { enableCpuMemArena: false, intraOpNumThreads: 2 },
    }) as Promise<FeatureExtractionPipeline>;
    return this.model;
  }

  embedMemory(text: string): Promise<Float32Array> {
    return this.embed(`title: none | text: ${text}`);
  }

  embedQuery(text: string): Promise<Float32Array> {
    return this.embed(`task: search result | query: ${text}`);
  }

  private async embed(text: string): Promise<Float32Array> {
    const output = await (await this.load())(text, { pooling: 'mean', normalize: true });
    return Float32Array.from(output.data as Float32Array);
  }
}

/** Kosinus-Ähnlichkeit; die Vektoren sind bereits normiert. */
export function similarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export const toBlob = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

/** Kopiert, weil SQLite den Puffer nicht auf 4 Byte ausrichtet. */
export const fromBlob = (b: Uint8Array) => new Float32Array(Uint8Array.from(b).buffer);
