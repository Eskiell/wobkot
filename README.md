# webkit
| Console | Supported firmwares |
|:---------:|:---------------------:|
| PS4 | 9.00 - 14.02 |
| PS5 | 3.00 - 14.23 |

# How to use

- place payloads based on console:
  - for ps5: `elfldr.elf` and `kexp.bin` in `src/ps5` folder.
  - for ps4: `payload.bin` in `src/ps4` folder.
- Open the published GitHub Pages site in the console web browser.

## Payload selection after the PS5 14.xx jailbreak

GitHub Pages is supported. After the jailbreak, the payload selection page opens
inside the active console session. Select payloads and choose **Send selected**;
nothing is sent automatically. No Python server or sending API is required.

The session stays alive behind the selection page because navigating away would
lose the native sender. Refreshing or opening `payloads.html` directly does not
preserve that session; use the link on that page to run the jailbreak again.

The catalog is the static `payloads.json` file. To add a payload, place its ELF
in the repository and add an entry with `name` and a relative `file` path. The
included entry uses the existing `src/ps5/pldmgr.elf` without duplicating it.
Payloads are downloaded only when selected for sending, and read in 16 KiB
slices for transmission to elfldr at `127.0.0.1:9021`.
