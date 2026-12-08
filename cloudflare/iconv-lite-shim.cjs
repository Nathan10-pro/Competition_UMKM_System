'use strict';

const ENCODING_MAP = {
  utf8: 'utf-8',
  'utf-8': 'utf-8',
  ascii: 'ascii',
  latin1: 'latin1',
  'iso-8859-1': 'iso-8859-1',
  utf16le: 'utf-16le',
  'utf-16le': 'utf-16le',
};

function normalizeEncoding(encoding) {
  const key = String(encoding || 'utf-8').trim().toLowerCase();
  return ENCODING_MAP[key] || null;
}

function encodingExists(encoding) {
  return normalizeEncoding(encoding) !== null;
}

function getDecoder(encoding) {
  const normalized = normalizeEncoding(encoding);
  if (!normalized) {
    throw new Error(`Encoding not recognized: '${encoding}'`);
  }

  const decoder = new TextDecoder(normalized === 'ascii' ? 'windows-1252' : normalized);
  return {
    write(chunk) {
      if (!chunk) return '';
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      return decoder.decode(bytes, { stream: true });
    },
    end() {
      return decoder.decode();
    },
  };
}

function decode(buffer, encoding) {
  const normalized = normalizeEncoding(encoding);
  if (!normalized) {
    throw new Error(`Encoding not recognized: '${encoding}'`);
  }
  const decoder = new TextDecoder(normalized === 'ascii' ? 'windows-1252' : normalized);
  return decoder.decode(buffer);
}

function encode(text, encoding = 'utf-8') {
  const normalized = normalizeEncoding(encoding);
  if (!normalized) {
    throw new Error(`Encoding not recognized: '${encoding}'`);
  }
  const bufEncoding = normalized === 'utf-8' ? 'utf8' : normalized === 'utf-16le' ? 'utf16le' : normalized;
  return Buffer.from(String(text ?? ''), bufEncoding);
}

module.exports = {
  encodingExists,
  getDecoder,
  decode,
  encode,
};
