import { useEffect, useState } from 'react';

export const useI18n = () => {
  const t = (key: string, substitutions?: string | string[]): string => {
    if (chrome?.i18n) {
      return chrome.i18n.getMessage(key, substitutions);
    }
    return key;
  };

  return { t };
};
