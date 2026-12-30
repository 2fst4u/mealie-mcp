export type BoundedText =
  | { exceeded: false; text: string }
  /** `announcedSize` is set when the Content-Length header alone was over the limit. */
  | { exceeded: true; announcedSize?: number };

/** Read a response body as text, giving up as soon as it is known to exceed `maxBytes`. */
export async function readBoundedText(res: Response, maxBytes: number): Promise<BoundedText> {
  const contentLength = res.headers?.get?.("content-length");
  if (contentLength) {
    const size = parseInt(contentLength, 10);
    if (!isNaN(size) && size > maxBytes) {
      await res.body?.cancel();
      return { exceeded: true, announcedSize: size };
    }
  }

  if (res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    let text = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { exceeded: true };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { exceeded: false, text };
  }

  const text = await res.text();
  return text.length > maxBytes ? { exceeded: true } : { exceeded: false, text };
}
