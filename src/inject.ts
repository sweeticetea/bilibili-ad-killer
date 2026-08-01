import { initializeAdBar, addAnimation, removeAnimation, cleanupAll, updateUiConfig } from './bilibili-ui';
import { convertSubtitleObjToStr, subtitle, getVideoIdFromCurrentPage } from './util';
import { thinkingAnimationClass, warningAnimationClass } from './style';
import { showToast, initToastMessages, messages, notifyDelayedMessages } from './toast';

interface AdTimeRange {
  startTime: number;
  endTime: number;
}

interface PageConfig {
  autoSkip: boolean;
  ignoreVideoLessThan5Minutes: boolean;
  ignoreVideoMoreThanMinutes: number;
  usingBrowserAIModel: boolean;
  upWhitelistIds: string[];
}

interface UpAuthorInfo {
  id: string;
  name: string;
}

let config: PageConfig | null = null;

console.log('📺 ✔️ Inject script ready, signaling to content script');

window.postMessage({ type: 'BILIBILI_AD_SKIP_READY' }, '*');

const webResponseCache: { [videoBvid: string]: object } = {};
let currentVideoId: string | null = null;
let latestIdentifyRequestId: string | null = null;
let processedVideoId: string | null = null;
let processingVideoId: string | null = null;
let whitelistManualSkipButtonVideoId: string | null = null;
let whitelistManualSkipButton: HTMLButtonElement | null = null;
let whitelistManualSkipButtonObserver: MutationObserver | null = null;
let whitelistManualSkipButtonTitleObserver: ResizeObserver | null = null;
let whitelistManualSkipButtonTitleElement: HTMLHeadingElement | null = null;
let whitelistManualSkipButtonPositionRaf: number | null = null;

const whitelistManualSkipButtonAttribute = 'data-bilibili-ad-killer-whitelist-skip';

window.addEventListener('message', (event) => {
  if (event.source !== window) {
    return;
  }

  if (event.data.type === 'TOASTIFY_LOADED') {
    const notifyWhenBodyReady = () => {
      if (document.body) {
        notifyDelayedMessages();
      } else {
        requestAnimationFrame(notifyWhenBodyReady);
      }
    };

    notifyWhenBodyReady();
    return;
  }

  if (event.data.type === 'BILIBILI_AD_SKIP_TOAST') {
    const toastData = event.data.data || {};
    showToast(toastData.message, toastData.type);
    return;
  }

  if (event.data.type === 'BILIBILI_AD_SKIP_CONFIG') {
    config = event.data.config as PageConfig;
    updateUiConfig({ autoSkip: Boolean(config?.autoSkip) });

    if (event.data.i18n) {
      initToastMessages(event.data.i18n);
    }

    console.log('📺 ⚙️ ✔️ Safe config received via postMessage:', {
      autoSkip: config?.autoSkip,
      ignoreVideoLessThan5Minutes: config?.ignoreVideoLessThan5Minutes,
      ignoreVideoMoreThanMinutes: config?.ignoreVideoMoreThanMinutes,
      usingBrowserAIModel: config?.usingBrowserAIModel,
      upWhitelistIds: config?.upWhitelistIds,
    });

    const videoId = getVideoIdFromCurrentPage();
    if (videoId && webResponseCache[videoId]) {
      void processPlayerResponse(webResponseCache[videoId], videoId);
    }
    return;
  }

  if (event.data.type === 'BILIBILI_AD_IDENTIFY_RESULT') {
    const resultData = event.data.data || {};
    if (!resultData.requestId || resultData.requestId !== latestIdentifyRequestId) {
      return;
    }

    const currentPageVideoId = getVideoIdFromCurrentPage();
    if (!resultData.videoId || resultData.videoId !== currentPageVideoId) {
      return;
    }

    removeAnimation();

    const adTimeRange = resultData.adTimeRange as AdTimeRange | null;
    if (!adTimeRange) {
      console.log('📺 ✔️ No ads detected in this video');
      return;
    }

    console.log('📺 ✔️ Ad detected:', adTimeRange);
    initializeAdBar(adTimeRange.startTime, adTimeRange.endTime);
  }
});

function getUpAuthorInfoFromVideoJsonLd(): UpAuthorInfo | null {
  const jsonLdScript = document.querySelector<HTMLScriptElement>(
    'script[data-vmid="video-jsonld"][type="application/ld+json"]',
  );
  if (!jsonLdScript?.textContent) {
    return null;
  }

  try {
    const jsonLd = JSON.parse(jsonLdScript.textContent);
    const metadataItems = Array.isArray(jsonLd) ? jsonLd : [jsonLd];

    for (const metadata of metadataItems) {
      if (!metadata || typeof metadata !== 'object') {
        continue;
      }

      const author = (metadata as { author?: unknown }).author;
      const authors = Array.isArray(author) ? author : [author];
      for (const candidate of authors) {
        if (!candidate || typeof candidate !== 'object') {
          continue;
        }

        const authorInfo = candidate as { '@id'?: unknown; name?: unknown };
        const authorUrl = typeof authorInfo['@id'] === 'string' ? authorInfo['@id'] : '';
        const upIdMatch = authorUrl.match(/space\.bilibili\.com\/(\d+)(?:[/?#]|$)/i);
        if (!upIdMatch) {
          continue;
        }

        return {
          id: upIdMatch[1],
          name: typeof authorInfo.name === 'string' ? authorInfo.name : '',
        };
      }
    }
  } catch (error) {
    console.warn('📺 ⚠️ Unable to parse video JSON-LD metadata:', error);
  }

  return null;
}

async function getUpAuthorInfo(videoId: string): Promise<UpAuthorInfo | null> {
  const initialAuthorInfo = getUpAuthorInfoFromVideoJsonLd();
  if (initialAuthorInfo || !config?.upWhitelistIds.length) {
    return initialAuthorInfo;
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
    if (getVideoIdFromCurrentPage() !== videoId) {
      return null;
    }

    const authorInfo = getUpAuthorInfoFromVideoJsonLd();
    if (authorInfo) {
      return authorInfo;
    }
  }

  return null;
}

function scheduleWhitelistManualSkipButtonPosition(): void {
  if (!whitelistManualSkipButton || whitelistManualSkipButtonPositionRaf !== null) {
    return;
  }

  whitelistManualSkipButtonPositionRaf = window.requestAnimationFrame(() => {
    whitelistManualSkipButtonPositionRaf = null;

    const button = whitelistManualSkipButton;
    if (!button || !document.body) {
      return;
    }

    if (!document.body.contains(button)) {
      document.body.appendChild(button);
    }

    const titleElement = document.querySelector<HTMLHeadingElement>(
      '.video-info-title-inner > h1[data-title]',
    );
    if (!titleElement) {
      button.style.display = 'none';
      return;
    }

    if (whitelistManualSkipButtonTitleElement !== titleElement) {
      whitelistManualSkipButtonTitleObserver?.disconnect();
      whitelistManualSkipButtonTitleObserver = new ResizeObserver(
        scheduleWhitelistManualSkipButtonPosition,
      );
      whitelistManualSkipButtonTitleObserver.observe(titleElement);
      whitelistManualSkipButtonTitleElement = titleElement;
    }

    button.style.display = 'inline-flex';
    const titleRect = titleElement.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    const left = Math.min(
      titleRect.right + 8,
      Math.max(12, window.innerWidth - buttonRect.width - 12),
    );
    const top = Math.max(
      8,
      Math.min(
        titleRect.top + (titleRect.height - buttonRect.height) / 2,
        window.innerHeight - buttonRect.height - 8,
      ),
    );

    button.style.left = `${left}px`;
    button.style.top = `${top}px`;
  });
}

function handleWhitelistManualSkipButtonViewportChange(): void {
  scheduleWhitelistManualSkipButtonPosition();
}

function removeWhitelistManualSkipButton(): void {
  if (whitelistManualSkipButtonPositionRaf !== null) {
    window.cancelAnimationFrame(whitelistManualSkipButtonPositionRaf);
    whitelistManualSkipButtonPositionRaf = null;
  }

  whitelistManualSkipButtonObserver?.disconnect();
  whitelistManualSkipButtonObserver = null;
  whitelistManualSkipButtonTitleObserver?.disconnect();
  whitelistManualSkipButtonTitleObserver = null;
  whitelistManualSkipButtonTitleElement = null;
  window.removeEventListener('resize', handleWhitelistManualSkipButtonViewportChange);
  window.removeEventListener('scroll', handleWhitelistManualSkipButtonViewportChange, true);

  whitelistManualSkipButton?.remove();
  document.querySelectorAll(`[${whitelistManualSkipButtonAttribute}]`).forEach((element) => {
    element.remove();
  });
  whitelistManualSkipButton = null;
  whitelistManualSkipButtonVideoId = null;
}

function addWhitelistManualSkipButton(response: object, videoId: string, author: UpAuthorInfo): void {
  removeWhitelistManualSkipButton();
  if (!document.body) {
    return;
  }

  whitelistManualSkipButtonVideoId = videoId;
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute(whitelistManualSkipButtonAttribute, '');
  button.textContent = '跳';
  button.setAttribute('aria-label', '执行广告跳过');
  button.title = `UP 主「${author.name || author.id}」在白名单中，点击后仍执行广告跳过`;
  button.style.cssText = [
    'position: fixed',
    'display: none',
    'align-items: center',
    'justify-content: center',
    'padding: 2px 8px',
    'border: 1px solid #00aeec',
    'border-radius: 4px',
    'background: #fff',
    'color: #00aeec',
    'font-size: 13px',
    'line-height: 20px',
    'cursor: pointer',
    'z-index: 1000',
  ].join(';');
  button.addEventListener('click', () => {
    removeWhitelistManualSkipButton();
    processedVideoId = null;
    void processPlayerResponse(response, videoId, true);
  });

  whitelistManualSkipButton = button;
  document.body.appendChild(button);
  whitelistManualSkipButtonObserver = new MutationObserver(
    scheduleWhitelistManualSkipButtonPosition,
  );
  whitelistManualSkipButtonObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
  window.addEventListener('resize', handleWhitelistManualSkipButtonViewportChange);
  window.addEventListener('scroll', handleWhitelistManualSkipButtonViewportChange, true);
  scheduleWhitelistManualSkipButtonPosition();
}

async function processPlayerResponse(
  response: object,
  videoId: string,
  ignoreWhitelist = false,
): Promise<void> {
  if (!config) {
    console.log('📺 ⏳ Waiting for configuration before processing video');
    return;
  }

  if (
    !videoId
    || videoId !== getVideoIdFromCurrentPage()
    || (!ignoreWhitelist && (processedVideoId === videoId || processingVideoId === videoId))
  ) {
    return;
  }

  processingVideoId = videoId;
  try {
    // @ts-ignore
    const videoDuration = window.__INITIAL_STATE__?.videoData?.duration;
    if (config.ignoreVideoLessThan5Minutes && typeof videoDuration === 'number' && videoDuration <= 60 * 5) {
      console.log(`📺 ✔️ Ignoring video processing: video duration (${videoDuration.toFixed(2)}s) is less than 5 minutes`);
      return;
    }

    if (
      config.ignoreVideoMoreThanMinutes > 0
      && typeof videoDuration === 'number'
      && videoDuration > 60 * config.ignoreVideoMoreThanMinutes
    ) {
      console.log(`📺 ✔️ Ignoring video processing: video duration (${videoDuration.toFixed(2)}s) is more than ${config.ignoreVideoMoreThanMinutes} minutes`);
      return;
    }

    const author = await getUpAuthorInfo(videoId);
    if (videoId !== getVideoIdFromCurrentPage()) {
      return;
    }

    if (!ignoreWhitelist && author && config.upWhitelistIds.includes(author.id)) {
      processedVideoId = videoId;
      console.log(`📺 ✔️ Skipping automatic ad processing for whitelisted UP: ${author.name || author.id} (${author.id})`);
      addWhitelistManualSkipButton(response, videoId, author);
      return;
    }

    removeWhitelistManualSkipButton();
    processedVideoId = videoId;
    await requestAdIdentification(response, videoId);
  } finally {
    if (processingVideoId === videoId) {
      processingVideoId = null;
    }
  }
}

async function requestAdIdentification(response: any, videoId: string): Promise<void> {
  if (!response.data?.name) {
    console.error('📺 ❌ Not login yet');
    showToast(messages.notLoginYet);
    return;
  }

  if (!response.data?.subtitle?.subtitles?.length) {
    console.error('📺 ❌ No subtitles found in response');
    addAnimation(warningAnimationClass);
    setTimeout(() => {
      removeAnimation();
    }, 1000 * 3);
    return;
  }

  const subtitles = response.data.subtitle.subtitles;
  const targetSubtitle = subtitles[0];
  if (!targetSubtitle.subtitle_url) {
    console.error('📺 ❌ Unable to get the subtitle url from', subtitles);
    addAnimation(warningAnimationClass);
    setTimeout(() => {
      removeAnimation();
    }, 1000 * 3);
    return;
  }

  const fullUrl = targetSubtitle.subtitle_url.startsWith('//')
    ? `https:${targetSubtitle.subtitle_url}`
    : targetSubtitle.subtitle_url;

  const jsonRes = await (await fetch(fullUrl)).json();
  const subtitlesRes: subtitle[] = jsonRes.body;
  const subtitleStr = convertSubtitleObjToStr(subtitlesRes);

  // @ts-ignore
  const videoTitle = window.__INITIAL_STATE__.videoData.title;
  // @ts-ignore
  const videoDescription = window.__INITIAL_STATE__.videoData.desc;

  latestIdentifyRequestId = `${videoId}:${Date.now()}`;
  addAnimation(thinkingAnimationClass);

  window.postMessage({
    type: 'BILIBILI_AD_IDENTIFY_REQUEST',
    data: {
      requestId: latestIdentifyRequestId,
      videoId,
      subtitleStr,
      videoTitle,
      videoDescription,
    }
  }, '*');
}

(function() {
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function(method: string, url: string | URL, ...args: any[]) {
    // @ts-ignore
    this._url = url.toString();
    // @ts-ignore
    return originalOpen.call(this, method, url, ...args);
  };

  XMLHttpRequest.prototype.send = function(...args: any[]) {
    // @ts-ignore
    const url = this._url;

    if (window.location.pathname.startsWith('/video/') && url && url.includes('api.bilibili.com/x/player/wbi/v2')) {
      this.addEventListener('load', async function() {
        try {
          if (this.status !== 200) {
            console.error('📺 ❌ Failed to fetch the api.bilibili.com/x/player/wbi/v2 API', this.status, this.responseText);
            return;
          }

          const videoId = getVideoIdFromCurrentPage();
          const response = JSON.parse(this.responseText);
          const videoBvid = response.data.bvid;
          webResponseCache[videoBvid] = response;

          if (videoBvid !== videoId) {
            return;
          }

          if (!videoId) {
            console.error('📺 ❌ No video ID found');
            return;
          }

          await processPlayerResponse(response, videoId);
        } catch (error) {
          console.error('📺 ❌ Error processing player response:', error);
          removeAnimation();
        }
      });
    }

    // @ts-ignore
    return originalSend.call(this, ...args);
  };
})();

function monitorUrlChanges() {
  setInterval(async () => {
    if (!window.location.pathname.startsWith('/video/')) {
      return;
    }

    const urlVideoId = getVideoIdFromCurrentPage();
    if (!urlVideoId || urlVideoId === currentVideoId) {
      return;
    }

    console.log('📺 🔄 URL changed:', currentVideoId, '→', urlVideoId);

    cleanupAll();
    removeAnimation();
    removeWhitelistManualSkipButton();
    currentVideoId = urlVideoId;
    processedVideoId = null;
    processingVideoId = null;

    if (webResponseCache[urlVideoId]) {
      await processPlayerResponse(webResponseCache[urlVideoId], urlVideoId);
    }
  }, 300);
}

if (window.location.pathname.startsWith('/video/')) {
  currentVideoId = getVideoIdFromCurrentPage();
}

monitorUrlChanges();
