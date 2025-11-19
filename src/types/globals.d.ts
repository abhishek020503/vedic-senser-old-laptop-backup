// src/types/globals.d.ts

declare module 'react-native-base64' {
  export function encode(data: string): string;
  export function decode(data: string): string;
}

declare global {
  // React Native built-in base64 functions
  function btoa(data: string): string;
  function atob(data: string): string;

  // Text encoding/decoding (also available in modern React Native)
  class TextEncoder {
    encode(input: string): Uint8Array;
  }

  class TextDecoder {
    constructor(encoding?: string);
    decode(input: Uint8Array): string;
  }
}

export {};
