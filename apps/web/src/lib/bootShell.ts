async function animationsSettled(shell: HTMLElement) {
  await Promise.allSettled(
    shell.getAnimations({ subtree: true }).map((animation) => animation.finished),
  );
}

async function fadeOut(shell: HTMLElement) {
  // Hidden pages pause animations, and nobody is watching.
  if (!document.hidden) {
    await animationsSettled(shell);
    shell.inert = true;
    shell.dataset.leaving = "";
    await animationsSettled(shell);
  }
  shell.remove();
}

/**
 * Fades the splash away once React has drawn into `root`. The app is already running underneath,
 * so letting the opening animation finish does not delay it.
 */
export function dismissBootShell(root: HTMLElement) {
  const shell = document.getElementById("boot-shell");
  if (!shell) return;
  const observer = new MutationObserver(() => {
    observer.disconnect();
    void fadeOut(shell);
  });
  observer.observe(root, { childList: true });
}
