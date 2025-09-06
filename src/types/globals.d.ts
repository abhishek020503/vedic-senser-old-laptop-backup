// src/types/globals.d.ts

declare global {
  // React Native built-in base64 functions
  function btoa(data: string): string;
  function atob(data: string): string;

  // Text encoding/decoding (also available in modern React Native)
  class TextEncoder {
    encode(input: string): Uint8Array;
  }

  class TextDecoder {
    decode(input: Uint8Array): string;
  }
}

export {};
