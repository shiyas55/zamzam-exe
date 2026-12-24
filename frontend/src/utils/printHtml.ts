/**
 * Print a self-contained HTML document at true 100% scale.
 * In Electron, prints through a hidden 1.0x-zoom BrowserWindow so the main UI's 70% zoom never shrinks printed bills.
 * Falls back to a hidden iframe in regular browsers.
 */
export async function printHtmlDocument(
  html: string,
  frameId = 'zamzam-print-frame',
  onDone?: () => void
): Promise<void> {
  if (typeof window !== 'undefined' && window.electron?.printHtml) {
    try {
      const res = await window.electron.printHtml(html);
      if (res?.success || /cancel/i.test(res?.failureReason || '')) {
        onDone?.();
        return;
      }
    } catch {
      // Fall through to iframe printing if IPC fails
    }
  }

  const oldFrame = document.getElementById(frameId);
  if (oldFrame) oldFrame.remove();

  const iframe = document.createElement('iframe');
  iframe.id = frameId;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = 'none';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    window.print();
    onDone?.();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      iframe.remove();
      onDone?.();
    }, 3000);
  }, 200);
}
