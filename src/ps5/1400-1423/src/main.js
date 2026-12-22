//#region Errors
window.onerror = function (message, source, line, column, error) {
  let msg = message;

  if (error && error.stack) {
    msg += `\n${error.stack}`;
  } else {
    msg += `\n@${source}:${line}:${column}`;
  }

  logger.error(msg);
  return true;
};

window.onunhandledrejection = function (event) {
  const err = event.reason;

  let msg = err && err.message ? err.message : String(err);

  if (err && err.stack) {
    msg += `\n${err.stack}`;
  }

  logger.error(msg);
};
//#endregion

//#region Loader
const LOAD_TIMEOUT_MS = 15000;
const CACHE_TAG = String(Date.now());

function load_script(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout loading script: ${src}`));
    }, LOAD_TIMEOUT_MS);

    function cleanup() {
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      script.remove();
    }

    script.src = src.includes('?') ? src : `${src}?v=${CACHE_TAG}`;
    script.onload = () => {
      cleanup();
      resolve();
    };
    script.onerror = () => {
      cleanup();
      reject(new Error(`Failed to load script: ${src}`));
    };

    document.head.appendChild(script);
  });
}

async function send_payload_manager() {
  const response = await fetch('../pldmgr.elf');
  if (!response.ok) throw new Error(`HTTP ${response.status}: pldmgr.elf`);

  const payload = new Uint8Array(await response.arrayBuffer());
  const header = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  if (payload.length < 0x1000 || header.getUint32(0, true) !== 0x464c457f) {
    throw new Error('pldmgr.elf is not an ELF');
  }

  const mark = arena_mark();
  let fd = -1n;
  try {
    const address = malloc(16);
    write_buffer(address, new Uint8Array([16, AF_INET, 0x23, 0x3d, 127, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]));
    const data = malloc(0x4000);
    const enable = malloc(4);
    write32(enable, 1);

    for (let attempt = 0; attempt < 40; attempt++) {
      fd = native_syscall(SYSCALL.socket, [AF_INET, SOCK_STREAM, 0]);
      if (fd < 0n) throw new Error('Unable to create elfldr socket');
      if (native_syscall(SYSCALL.connect, [fd, address, 16]) === 0n) break;
      native_syscall(SYSCALL.close, [fd]);
      fd = -1n;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (fd < 0n) throw new Error('elfldr is not listening on port 9021');
    if (native_syscall(SYSCALL.setsockopt, [fd, SOL_SOCKET, SO_NOSIGPIPE, enable, 4]) < 0n) {
      throw new Error('Unable to set SO_NOSIGPIPE on elfldr socket');
    }

    logger.info('Sending pldmgr.elf to elfldr...');
    for (let offset = 0; offset < payload.length;) {
      const length = Math.min(0x4000, payload.length - offset);
      write_buffer(data, payload.subarray(offset, offset + length));
      let sent = 0;
      while (sent < length) {
        const written = Number(native_syscall(SYSCALL.write, [fd, data + sent, length - sent]));
        if (written <= 0 || written > length - sent) {
          throw new Error(`pldmgr.elf socket write failed (${written})`);
        }
        sent += written;
      }
      offset += length;
    }
    logger.info('pldmgr.elf sent');
  } finally {
    try {
      if (fd >= 0n) native_syscall(SYSCALL.close, [fd]);
    } finally {
      arena_release(mark);
    }
  }
}

//#endregion

//#region Bootstrap
async function main() {
  await load_script('src/core.js');
  logger.init();

  version.init();

  await load_script('src/firmware/supported.js');

  if (version.console !== 5) throw new Error(`Unsupported console ${version.console}`);

  // Autodetect firmware, show it under the brand, and gate on the supported list.
  const fw_supported =
    typeof SUPPORTED_FIRMWARES !== 'undefined' && SUPPORTED_FIRMWARES.indexOf(FW_VERSION) !== -1;
  show_firmware(FW_VERSION, fw_supported);

  if (!fw_supported) {
    const list =
      typeof SUPPORTED_FIRMWARES !== 'undefined' ? SUPPORTED_FIRMWARES.join(', ') : '(none)';
    logger.info(`Firmware ${FW_VERSION} is not supported by ElNino.`);
    logger.info(`Supported firmwares: ${list}.`);
    set_status('Unsupported firmware');
    return;
  }

  logger.info(`Detected PS5 firmware ${FW_VERSION} — supported.`);

  await load_script(`src/firmware/offsets/${FW_VERSION}.js`);
  if (typeof OFFSETS === 'undefined' || OFFSETS.firmware !== FW_VERSION) {
    throw new Error(`Offsets do not match firmware ${FW_VERSION}`);
  }
  if (OFFSETS.calibrated === false) {
    logger.info(`offsets: placeholder values for ${FW_VERSION}`);
  }
  await load_script(`src/firmware/calibration/${FW_VERSION}.js`);
  if (typeof GEOMETRY === 'undefined' || GEOMETRY.firmware !== FW_VERSION) {
    throw new Error(`Calibration does not match firmware ${FW_VERSION}`);
  }
  if (!GEOMETRY.calibrated) {
    logger.info(`geometry: placeholder values for ${FW_VERSION}`);
  }
  await load_script('src/firmware/impl.js');
  await load_script('src/webkit/arw.js');
  const bootScript = /(?:\?|&)(?:full|debug|slow)=1\b/.test(window.location.search)
 ? 'src/native/boot.original.js'
 : 'src/native/boot.fast.js';
 await load_script(bootScript);
  await load_script('src/native/rop.js');
  await load_script('src/native/call.js');
  await load_script('src/native/arena.js');
  await load_script('src/userland.js');
  await load_script('src/webkit/fontranges-entry.js');

  const result = await fontranges_main();

  if (!result.ok) {
    logger.error(`verdict: ${result.verdict}`);
    return;
  }

  await send_payload_manager();
  show_success();
  logger.info(`pid = ${result.verdict}`);
}
//#endregion

//#region Firmware UI
// Shows the autodetected firmware under the brand line and colours it by support.
function show_firmware(fw, supported) {
  try {
    const el = document.getElementById('fw-detect');
    if (!el) return;
    el.textContent = `PS5 firmware ${fw} — ${supported ? 'supported' : 'not supported'}`;
    el.classList.remove('fw-ok', 'fw-bad');
    el.classList.add(supported ? 'fw-ok' : 'fw-bad');
    el.hidden = false;
  } catch (ignore) {}
}

// Updates the console status pill (e.g. "Ready" -> "Unsupported firmware").
function set_status(text) {
  try {
    const t = document.getElementById('status-text');
    if (t) t.textContent = text;
  } catch (ignore) {}
}

// Shown once when the chain succeeds: a success banner at the bottom (the green
// twin of the red restart banner) telling the user the jailbreak is done.
function show_success() {
  try {
    const el = document.getElementById('success-banner');
    if (el) {
      el.innerHTML =
        '\uD83C\uDFC4 <strong>Jailbreak complete!</strong> ElNino rode the wave all the way in &mdash; your PS5 is yours now. Go have some fun. \uD83E\uDD19';
      el.hidden = false;
    }
    set_status('Jailbroken');
  } catch (ignore) {}
}
//#endregion

main().catch((error) => logger.error((error && error.stack) || error));
