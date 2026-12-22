(function () {
  if (!native_context || typeof native_context.payload_syscall !== 'function') {
    throw new Error('elfldr did not start; the payload sender is unavailable.');
  }
  const syscall = native_context.payload_syscall;
  let busy = false;

  function read_blob(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(reader.error || new Error('Unable to read payload'));
      reader.readAsArrayBuffer(blob);
    });
  }

  async function send(blob, progress) {
    if (busy) throw new Error('A payload is already being sent.');
    busy = true;
    let mark;
    let fd = -1n;
    try {
      if (!blob || blob.size < 0x1000) throw new Error('Payload is not an ELF');
      const header = await read_blob(blob.slice(0, 4));
      if (header.length !== 4 || header[0] !== 0x7f || header[1] !== 0x45 || header[2] !== 0x4c || header[3] !== 0x46) {
        throw new Error('Payload is not an ELF');
      }

      mark = arena_mark();
      const address = malloc(16);
      write_buffer(address, new Uint8Array([16, AF_INET, 0x23, 0x3d, 127, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]));
      const data = malloc(0x4000);
      const enable = malloc(4);
      write32(enable, 1);

      for (let attempt = 0; attempt < 40; attempt++) {
        fd = syscall(SYSCALL.socket, [AF_INET, SOCK_STREAM, 0]);
        if (fd < 0n) throw new Error('Unable to create elfldr socket');
        if (syscall(SYSCALL.connect, [fd, address, 16]) === 0n) break;
        syscall(SYSCALL.close, [fd]);
        fd = -1n;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (fd < 0n) throw new Error('elfldr is not listening on port 9021');
      if (syscall(SYSCALL.setsockopt, [fd, SOL_SOCKET, SO_NOSIGPIPE, enable, 4]) < 0n) {
        throw new Error('Unable to set SO_NOSIGPIPE on elfldr socket');
      }

      for (let offset = 0; offset < blob.size;) {
        const chunk = await read_blob(blob.slice(offset, offset + 0x4000));
        if (!chunk.length) throw new Error('Unable to read payload chunk');
        write_buffer(data, chunk);
        let sent = 0;
        while (sent < chunk.length) {
          const written = Number(syscall(SYSCALL.write, [fd, data + sent, chunk.length - sent]));
          if (written <= 0 || written > chunk.length - sent) throw new Error(`Payload socket write failed (${written})`);
          sent += written;
        }
        offset += chunk.length;
        if (typeof progress === 'function') progress(offset, blob.size);
      }
    } finally {
      try {
        if (fd >= 0n) syscall(SYSCALL.close, [fd]);
      } finally {
        if (mark !== undefined) arena_release(mark);
        busy = false;
      }
    }
  }

  window.wobkotPayloads = Object.freeze({ send: send });
  const page = new URL('../../../payloads.html', document.baseURI);
  const frame = document.createElement('iframe');
  frame.title = 'Payload selection';
  frame.src = page.href;
  frame.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;border:0;background:#131416;z-index:2147483647';
  frame.onload = () => frame.contentWindow.focus();
  document.body.appendChild(frame);
  window.history.replaceState(null, '', page.href);
})();
