import * as Y from 'yjs'

// The server sends a complete v1 update. Call after applying it to doc. A new
// client has nothing to send back, but still needs a packet for the saved ACK.
// A reconnecting client may have edits the server never received, including
// deletions, which aren't represented by a Yjs state vector.
export function reconnectUpdate(doc, initialUpdate, first = false) {
  if (first) return new Uint8Array([0, 0])
  const remote = Y.encodeStateVectorFromUpdate(initialUpdate)
  const delta = Y.encodeStateAsUpdate(doc, remote)
  // Yjs appends the complete deletion set even when there are no new structs.
  // Avoid re-broadcasting it if it already matches the server's deletion set.
  if (delta[0] === 0 && delta.length > 2) {
    const deleted = Y.diffUpdate(initialUpdate, remote)
    if (delta.length === deleted.length && delta.every((byte, i) => byte === deleted[i])) {
      return new Uint8Array([0, 0])
    }
  }
  return delta
}
