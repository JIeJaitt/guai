# Todo

## Kernel stays in Electron

guai does not need a Go rewrite. The window, settings, diff cards, and approval buttons stay in Electron and React. Choosing a folder, and storing a secret with operating-system encryption, are Electron capabilities. Moving those into Go is a poor fit.

The only part worth considering for Go later is the kernel in `src/main`: the model loop, read, glob, grep, writes after approval, PowerShell, and the session jsonl. The shape would be a separate process. Electron would send the user line and the write and run approvals over a local interface, and receive streamed text and tool cards back.

Do not do that now. Read, edit, and run already work in the Electron main process, and they share one TypeScript codebase with the UI. Splitting the kernel into Go adds a second build and a process boundary, and it adds no new capability.

Revisit only if one of these becomes true:

- The kernel must run without the window, for example as a CLI, or a task must keep running after the window restarts.
- File and command execution should live in a different process from the UI.

Until then, keep the kernel in the Electron main process.
