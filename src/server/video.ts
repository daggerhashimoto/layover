// Safari starts playback with a two-byte probe. Workers Static Assets currently
// returns the whole file, so handle single byte ranges for the two MP4s here.
export async function serveVideo(req: Request, assets: Fetcher): Promise<Response> {
  const file = await assets.fetch(req)
  if (file.status !== 200 || !file.headers.get('Content-Type')?.startsWith('video/mp4')) return file

  const headers = new Headers(file.headers)
  headers.set('Accept-Ranges', 'bytes')
  const range = req.headers.get('Range')?.match(/^bytes=(\d*)-(\d*)$/i)
  const tag = req.headers.get('If-Range')
  if (
    req.method !== 'GET' ||
    !file.body ||
    (!range?.[1] && !range?.[2]) ||
    (tag && tag !== headers.get('ETag'))
  ) {
    return new Response(file.body, { headers })
  }

  const cached = headers.has('Content-Length') ? null : await file.blob()
  const size = cached?.size ?? Number(headers.get('Content-Length'))
  const first = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(size, Number(range[2]) + 1) : size
  headers.delete('Content-Length')
  if (first >= end) {
    if (!cached) await file.body.cancel()
    headers.set('Content-Range', 'bytes */' + size)
    return new Response(null, { status: 416, headers })
  }

  headers.set('Content-Range', 'bytes ' + first + '-' + (end - 1) + '/' + size)
  const body = cached ? cached.slice(first, end) : sliceStream(file.body, first, end)
  return new Response(body, { status: 206, headers })
}

// Keep the response length known without buffering a full walkthrough per viewer.
function sliceStream(source: ReadableStream<Uint8Array>, first: number, end: number) {
  const stream = new FixedLengthStream(end - first)
  const reader = source.getReader()
  const writer = stream.writable.getWriter()
  async function send() {
    let offset = 0
    try {
      while (offset < end) {
        const { done, value } = await reader.read()
        if (done) break
        const next = offset + value.length
        if (next > first) {
          await writer.write(value.subarray(Math.max(first - offset, 0), end - offset))
        }
        offset = next
      }
      await writer.close()
    } catch (error) {
      await writer.abort(error)
    } finally {
      await reader.cancel()
    }
  }
  void send()
  return stream.readable
}
