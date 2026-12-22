# webkit
| Console | Supported firmwares |
|:---------:|:---------------------:|
| PS4 | 9.00 - 14.02 |
| PS5 | 3.00 - 14.23 |

# How to use

- place payloads based on console:
  - for ps5: `elfldr.elf` and `kexp.bin` in `src/ps5` folder.
  - for ps4: `payload.bin` in `src/ps4` folder.
- `py host.py`
- open console web browser and type `https://{PC_IP}`

## Payload selection after the PS5 14.xx jailbreak

After a successful jailbreak, the browser opens `payloads.html`. Select the
payloads to send and choose **Send selected**. Nothing is sent automatically.

Run the updated `host.py` on a computer reachable from the PS5. It streams the
selected files to the console's elfldr on TCP port 9021, using the address of
the browser connecting to the server. The payload bytes stay off the browser's
JavaScript heap. This requires a direct connection to `host.py`; static hosting
does not provide the sending API.

Place additional ELF payloads in `src/ps5` beside `pldmgr.elf`. The page lists
valid ELF files from that directory, excluding the bootstrap `elfldr.elf`.
