import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { EvidenceVideoMetadata } from '../types/skillcheck';

export const MAX_VIDEO_BYTES = 3_500_000; // 3.5 MB hard cap
export const CHUNK_CHAR_SIZE = 350_000; // <= 350 KB base64 chunk

export async function sha256HexBytes(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256HexText(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  return sha256HexBytes(bytes.buffer);
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',').pop() || '' : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function saveEvidenceVideoToFirestore(params: {
  videoId: string;
  uid: string;
  receiptId: string;
  mimeType: string;
  byteLength: number;
  durationSec: number;
  base64Data: string;
  videoHashSha256: string;
}): Promise<string> {
  const cleanBase64 = params.base64Data.includes(',')
    ? params.base64Data.split(',').pop() || ''
    : params.base64Data;

  const chunks: string[] = [];
  for (let offset = 0; offset < cleanBase64.length; offset += CHUNK_CHAR_SIZE) {
    chunks.push(cleanBase64.slice(offset, offset + CHUNK_CHAR_SIZE));
  }

  if (chunks.length === 0 || chunks.length > 25) {
    throw new Error('Video chunk count is outside the supported Firestore limit (1–25 chunks).');
  }

  const normalizedMime = params.mimeType.split(';')[0].trim().toLowerCase() || 'video/webm';
  const metaPath = `evidenceVideos/${params.videoId}`;
  try {
    await setDoc(doc(db, 'evidenceVideos', params.videoId), {
      uid: params.uid,
      receiptId: params.receiptId,
      mimeType: normalizedMime,
      byteLength: params.byteLength,
      durationSec: Math.max(0, Math.min(120, Math.round(params.durationSec * 10) / 10)),
      chunkCount: chunks.length,
      videoHashSha256: params.videoHashSha256.toLowerCase(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, metaPath);
  }

  for (let i = 0; i < chunks.length; i++) {
    const chunkPath = `evidenceVideos/${params.videoId}/chunks/${i}`;
    try {
      await setDoc(doc(db, 'evidenceVideos', params.videoId, 'chunks', String(i)), {
        data: chunks[i],
        index: i,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, chunkPath);
    }
  }

  return params.videoId;
}

export interface LoadedEvidenceVideo {
  metadata: EvidenceVideoMetadata;
  blobUrl: string;
  recomputedHashSha256: string;
  hashMatchesReceipt: boolean;
}

export async function loadAndVerifyEvidenceVideo(
  videoId: string,
  expectedReceiptHash?: string
): Promise<LoadedEvidenceVideo | null> {
  const cleanId = videoId.trim();
  if (!cleanId) return null;

  const metaPath = `evidenceVideos/${cleanId}`;
  let metaSnap;
  try {
    metaSnap = await getDoc(doc(db, 'evidenceVideos', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, metaPath);
  }

  if (!metaSnap.exists()) return null;
  const metadata = {
    id: metaSnap.id,
    ...(metaSnap.data() as Omit<EvidenceVideoMetadata, 'id'>),
  };

  const chunksPath = `evidenceVideos/${cleanId}/chunks`;
  let chunksSnap;
  try {
    chunksSnap = await getDocs(
      query(collection(db, 'evidenceVideos', cleanId, 'chunks'), orderBy('index', 'asc'))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunksPath);
  }

  const orderedChunks = chunksSnap.docs
    .map((d) => d.data() as { data: string; index: number })
    .sort((a, b) => a.index - b.index);

  if (orderedChunks.length !== metadata.chunkCount) {
    throw new Error(
      `Incomplete video evidence: expected ${metadata.chunkCount} chunks, found ${orderedChunks.length}.`
    );
  }

  const fullBase64 = orderedChunks.map((c) => c.data).join('');
  const bytes = base64ToUint8Array(fullBase64);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const recomputedHashSha256 = await sha256HexBytes(copy.buffer);
  const blob = new Blob([copy.buffer], { type: metadata.mimeType || 'video/webm' });
  const blobUrl = URL.createObjectURL(blob);

  const hashTarget = (expectedReceiptHash || metadata.videoHashSha256 || '').toLowerCase();
  const hashMatchesReceipt = Boolean(hashTarget && recomputedHashSha256 === hashTarget);

  return {
    metadata,
    blobUrl,
    recomputedHashSha256,
    hashMatchesReceipt,
  };
}
