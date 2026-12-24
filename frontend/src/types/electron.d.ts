declare global {
  interface Window {
    electron?: {
      isElectron: boolean;
      platform: string;
      getZoomLevel?: () => number;
      setZoomLevel?: (zoom: number) => number;
      isFullscreen?: () => boolean;
      toggleFullscreen?: () => boolean;
      setFullscreen?: (value: boolean) => boolean;
      minimizeWindow?: () => void;
      hideWindow?: () => void;
      quitApp?: () => void;
      printHtml?: (html: string) => Promise<{ success: boolean; failureReason?: string }>;
    };
  }
}

export {};
