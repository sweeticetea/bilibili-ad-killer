import React, { useState, useEffect, useRef } from 'react';
import { Accordion, Button, Group, Modal, NumberInput, PasswordInput, Select, Stack, Switch, Text, TextInput, Autocomplete } from '@mantine/core';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import { useI18n } from '../hooks/useI18n';
import {
  getAiModelHint,
  AIProvider,
  DEFAULT_CONFIG,
  getDefaultAiModelForProvider,
  getModelOptionsByProvider,
  isMixedContentApiBaseUrl,
  isOpenAIFullEndpointUrl,
  isValidApiBaseUrl,
  normalizeApiBaseUrl,
  normalizeIgnoreVideoMoreThanMinutes,
  normalizeUpWhitelistIds,
  normalizeUserConfig,
  type UserConfig,
  type UserConfigInput,
} from '../config';
import './App.css';

interface ConfigForm {
  aiProvider: AIProvider;
  aiModel: string;
  apiKey: string;
  apiBaseUrl: string;
}

interface BackupFile {
  type: 'bilibili-ad-killer-backup';
  version: 1;
  config: UserConfig;
}

interface WhitelistUpInfo {
  name: string | null;
  status: 'loading' | 'success' | 'error';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function downloadJsonFile(fileName: string, data: BackupFile): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

const App: React.FC = () => {
  const { t } = useI18n();
  const [autoSkip, setAutoSkip] = useState<boolean>(DEFAULT_CONFIG.autoSkip);
  const [ignoreVideoLessThan5Minutes, setignoreVideoLessThan5Minutes] = useState<boolean>(DEFAULT_CONFIG.ignoreVideoLessThan5Minutes);
  const [ignoreVideoMoreThanMinutes, setIgnoreVideoMoreThanMinutes] = useState<number>(DEFAULT_CONFIG.ignoreVideoMoreThanMinutes);

  const [browserModelReachable, setBrowserModelReachable] = useState<boolean>(false);
  const [browserModelDownloadProgress, updateBrowserModelDownloadProgress] = useState<number>(0);
  const [browserModelInDownloading, setBrowserModelInDownloading] = useState<boolean>(false);
  const [browserModelAvailable, setBrowserModelAvailable] = useState<boolean>(false);
  const [usingBrowserAIModel, setUsingBrowserAIModel] = useState<boolean>(DEFAULT_CONFIG.usingBrowserAIModel);
  const [aiProvider, setAiProvider] = useState<AIProvider>(DEFAULT_CONFIG.aiProvider);
  const [aiModelInput, setAiModelInput] = useState<string>(DEFAULT_CONFIG.aiModel);
  const [upWhitelistIds, setUpWhitelistIds] = useState<string[]>(DEFAULT_CONFIG.upWhitelistIds);
  const [upWhitelistInput, setUpWhitelistInput] = useState<string>('');
  const [upWhitelistInputError, setUpWhitelistInputError] = useState<string | null>(null);
  const [isWhitelistModalOpen, setIsWhitelistModalOpen] = useState(false);
  const [whitelistUpInfoById, setWhitelistUpInfoById] = useState<Record<string, WhitelistUpInfo>>({});
  const backupImportInputRef = useRef<HTMLInputElement>(null);

  async function checkLocalModelAvailability(): Promise<boolean> {
    if (!window.LanguageModel) {
      showFailedNotification(t("browserModelNotSupported"))
      setBrowserModelReachable(false);
      setBrowserModelAvailable(false)
      return false;
    }

    const availability = await LanguageModel.availability({
      languages: ["cn"]
    });
    
    console.log("📺 🤖 Browser AI model availability", availability);
    if (availability == "unavailable") {
      showFailedNotification(t("browserModelNotSupported"))
      setBrowserModelInDownloading(false);
      setBrowserModelReachable(false);
      setBrowserModelAvailable(false)
      return false;
    }

    if (availability == "downloadable") {
      showSuccessNotification(t("modelIsDownloading"))
      downloadLocalModel();
      setBrowserModelInDownloading(false);
      setBrowserModelReachable(true);
      setBrowserModelAvailable(false)
      return false;
    }

    if (availability == "available") {
      setBrowserModelInDownloading(false);
      setBrowserModelReachable(true);
      setBrowserModelAvailable(true)
      return true;
    }


    if (availability == "downloading") {
      showSuccessNotification(t("modelIsDownloading"))
      setBrowserModelInDownloading(true);
      setBrowserModelReachable(true);
      setBrowserModelAvailable(false)
      return false;
    }

    return false;
  }

  async function downloadLocalModel() {
    return;

    if (!window.LanguageModel) {
      return;
    }

    try {
      await LanguageModel.create({
        monitor(m) {
          m.addEventListener('downloadprogress', (e:any) => {
            const downloadprogress = Math.round(e.loaded * 100);
            console.log("Download progress", downloadprogress)
          });
        },
      });
    } catch (error) {
      console.log(error);
      showFailedNotification(t('failedToDownloadModel'))
    }
  }
  
  useEffect(() => {
    const loadSettings = async () => {
      const result = await chrome.storage.local.get([
        'autoSkip',
        'usingBrowserAIModel',
        'ignoreVideoLessThan5Minutes',
        'ignoreVideoMoreThanMinutes',
        'ignoreVideoMoreThan30Minutes',
        'upWhitelistIds',
      ]);
      const normalizedConfig = normalizeUserConfig(result);
      console.log("📺 ✔️ Loading settings:", result.autoSkip, result.usingBrowserAIModel, result.ignoreVideoLessThan5Minutes, normalizedConfig.ignoreVideoMoreThanMinutes);
      if (result.autoSkip !== undefined) {
        setAutoSkip(result.autoSkip);
      } else {
        await chrome.storage.local.set({ autoSkip: DEFAULT_CONFIG.autoSkip });
      }

      if (result.usingBrowserAIModel !== undefined) {
        setUsingBrowserAIModel(result.usingBrowserAIModel);
      } else {
        await chrome.storage.local.set({ usingBrowserAIModel: DEFAULT_CONFIG.usingBrowserAIModel });
      }

      if (result.ignoreVideoLessThan5Minutes !== undefined) {
        setignoreVideoLessThan5Minutes(result.ignoreVideoLessThan5Minutes);
      } else {
        await chrome.storage.local.set({ ignoreVideoLessThan5Minutes: DEFAULT_CONFIG.ignoreVideoLessThan5Minutes });
      }

      setIgnoreVideoMoreThanMinutes(normalizedConfig.ignoreVideoMoreThanMinutes);
      if (result.ignoreVideoMoreThanMinutes !== normalizedConfig.ignoreVideoMoreThanMinutes) {
        await chrome.storage.local.set({
          ignoreVideoMoreThanMinutes: normalizedConfig.ignoreVideoMoreThanMinutes,
        });
      }

      const normalizedUpWhitelistIds = normalizeUpWhitelistIds(result.upWhitelistIds);
      setUpWhitelistIds(normalizedUpWhitelistIds);
      if (
        result.upWhitelistIds === undefined
        || JSON.stringify(result.upWhitelistIds) !== JSON.stringify(normalizedUpWhitelistIds)
      ) {
        await chrome.storage.local.set({ upWhitelistIds: normalizedUpWhitelistIds });
      }
    };
    
    loadSettings();
    // checkLocalModelAvailability();
  }, []);

  const showSuccessNotification = (message: string) => {
    notifications.show({
      title: t('saved'),
      message: message,
      color: 'green',
      position: 'top-right',
    });
  }

  const showFailedNotification = (message: string) => {
    notifications.show({
      title: t('error'),
      message: message,
      color: 'red',
      position: 'top-right',
    });
  }

  const updateAutoSkip = async (value: boolean) => {
    setAutoSkip(value);
    await chrome.storage.local.set({ autoSkip: value });
    showSuccessNotification(t('refreshToApply'));
  }

  const updateUsingBrowserAIModel = async (value: boolean) => {
    const browserAIModelAvailable = await checkLocalModelAvailability();
    if (!browserAIModelAvailable) {
      return;
    }
    
    setUsingBrowserAIModel(value);
    await chrome.storage.local.set({ usingBrowserAIModel: value });
    showSuccessNotification(t('refreshToApply'));
  }

  const updateignoreVideoLessThan5Minutes = async (value: boolean) => {
    setignoreVideoLessThan5Minutes(value);
    await chrome.storage.local.set({ ignoreVideoLessThan5Minutes: value });
    showSuccessNotification(t('refreshToApply'));
  }

  const updateIgnoreVideoMoreThanMinutes = async (value: number) => {
    const normalizedMinutes = normalizeIgnoreVideoMoreThanMinutes(value);
    setIgnoreVideoMoreThanMinutes(normalizedMinutes);
    await chrome.storage.local.set({ ignoreVideoMoreThanMinutes: normalizedMinutes });
    showSuccessNotification(t('refreshToApply'));
  }

  const updateUpWhitelistIds = async (value: string[]) => {
    const normalizedUpWhitelistIds = normalizeUpWhitelistIds(value);
    setUpWhitelistIds(normalizedUpWhitelistIds);
    await chrome.storage.local.set({ upWhitelistIds: normalizedUpWhitelistIds });
    showSuccessNotification(t('refreshToApply'));
  }

  const addUpWhitelistId = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const upId = upWhitelistInput.trim();
    if (!/^\d+$/.test(upId)) {
      setUpWhitelistInputError(t('invalidUpId'));
      return;
    }

    setUpWhitelistInputError(null);
    setUpWhitelistInput('');
    if (upWhitelistIds.includes(upId)) {
      return;
    }

    await updateUpWhitelistIds([...upWhitelistIds, upId]);
  }

  const removeUpWhitelistId = async (upId: string) => {
    await updateUpWhitelistIds(upWhitelistIds.filter((id) => id !== upId));
  }

  const form = useForm<ConfigForm>({
    mode: 'uncontrolled',
    initialValues: {
      aiProvider: DEFAULT_CONFIG.aiProvider,
      aiModel: DEFAULT_CONFIG.aiModel,
      apiKey: DEFAULT_CONFIG.apiKey,
      apiBaseUrl: DEFAULT_CONFIG.apiBaseUrl,
    },
    validate: {
      apiBaseUrl: (value) => {
        const currentProvider = form.getValues().aiProvider;
        if (!isValidApiBaseUrl(value, currentProvider)) {
          if ((currentProvider === 'openai' || currentProvider === 'deepseek') && isOpenAIFullEndpointUrl(value)) {
            return t('openAiEndpointPathNotSupported');
          }
          return t('invalidApiBaseUrl');
        }

        if (
          (currentProvider === 'openai' || currentProvider === 'deepseek')
          && isMixedContentApiBaseUrl(value, 'https:')
        ) {
          return t('httpsPageCannotUseHttpApiBaseUrl');
        }

        return null;
      },
    }
  });

  useEffect(() => {
    const loadFormData = async () => {
      const result = await chrome.storage.local.get(['aiProvider', 'aiModel', 'apiKey', 'apiBaseUrl']);
      const normalizedConfig = normalizeUserConfig(result);
      setAiProvider(normalizedConfig.aiProvider);
      
      form.setValues({
        aiProvider: normalizedConfig.aiProvider,
        aiModel: normalizedConfig.aiModel,
        apiKey: normalizedConfig.apiKey,
        apiBaseUrl: normalizedConfig.apiBaseUrl,
      });
      setAiModelInput(normalizedConfig.aiModel);
      form.resetDirty();
    };
    
    loadFormData();
  }, []);

  const handleSubmit = async (values: ConfigForm) => {
    const normalizedConfig = normalizeUserConfig(values);
    console.log('Saving config:', normalizedConfig);
    await chrome.storage.local.set({
      aiProvider: normalizedConfig.aiProvider,
      aiModel: normalizedConfig.aiModel,
      apiKey: normalizedConfig.apiKey,
      apiBaseUrl: normalizedConfig.apiBaseUrl
    });
    form.setValues({
      aiProvider: normalizedConfig.aiProvider,
      aiModel: normalizedConfig.aiModel,
      apiKey: normalizedConfig.apiKey,
      apiBaseUrl: normalizedConfig.apiBaseUrl,
    });
    setAiModelInput(normalizedConfig.aiModel);
    form.resetDirty();
    showSuccessNotification(t('refreshToApply'));
  };

  const getStoredConfig = async (): Promise<UserConfig> => {
    const result = await chrome.storage.local.get([
      ...Object.keys(DEFAULT_CONFIG),
      'ignoreVideoMoreThan30Minutes',
    ]);
    return normalizeUserConfig(result);
  };

  const applyConfigToPopup = (config: UserConfig) => {
    setAutoSkip(config.autoSkip);
    setignoreVideoLessThan5Minutes(config.ignoreVideoLessThan5Minutes);
    setIgnoreVideoMoreThanMinutes(config.ignoreVideoMoreThanMinutes);
    setUsingBrowserAIModel(config.usingBrowserAIModel);
    setAiProvider(config.aiProvider);
    setAiModelInput(config.aiModel);
    setUpWhitelistIds(config.upWhitelistIds);
    form.setValues({
      aiProvider: config.aiProvider,
      aiModel: config.aiModel,
      apiKey: config.apiKey,
      apiBaseUrl: config.apiBaseUrl,
    });
    form.resetDirty();
  };

  const exportBackup = async () => {
    downloadJsonFile('bilibili-ad-killer-backup.json', {
      type: 'bilibili-ad-killer-backup',
      version: 1,
      config: await getStoredConfig(),
    });
  };

  const importBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) {
      return;
    }

    try {
      const backup: unknown = JSON.parse(await file.text());
      if (
        !isRecord(backup)
        || backup.type !== 'bilibili-ad-killer-backup'
        || backup.version !== 1
        || !isRecord(backup.config)
      ) {
        throw new Error('Invalid backup file');
      }

      const importedConfig = normalizeUserConfig({
        ...backup.config,
      } as UserConfigInput);
      await chrome.storage.local.set(importedConfig);
      applyConfigToPopup(importedConfig);
      showSuccessNotification(t('importSuccess'));
    } catch (error) {
      console.error('Failed to import backup:', error);
      showFailedNotification(t('importFailed'));
    }
  };

  const fetchUpName = async (upId: string): Promise<string> => {
    const endpointUrls = [
      `https://api.bilibili.com/x/space/acc/info?mid=${encodeURIComponent(upId)}`,
      `https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(upId)}`,
    ];
    let lastError = 'UP name not found in API response';

    for (const endpointUrl of endpointUrls) {
      try {
        const response = await fetch(endpointUrl, {
          credentials: 'include',
          referrer: 'https://www.bilibili.com/',
          referrerPolicy: 'strict-origin-when-cross-origin',
          headers: {
            Accept: 'application/json, text/plain, */*',
          },
        });
        if (!response.ok) {
          lastError = `Unable to load UP info: ${response.status}`;
          continue;
        }

        const responseData: unknown = await response.json();
        if (!isRecord(responseData)) {
          lastError = 'Invalid UP info API response';
          continue;
        }

        if (responseData.code !== 0) {
          lastError = `Bilibili API error: ${String(responseData.code)} ${String(responseData.message || '')}`.trim();
          continue;
        }

        if (!isRecord(responseData.data)) {
          lastError = 'Invalid UP info API response';
          continue;
        }

        const directName = responseData.data.name;
        if (typeof directName === 'string' && directName.trim()) {
          return directName.trim();
        }

        const card = responseData.data.card;
        if (isRecord(card) && typeof card.name === 'string' && card.name.trim()) {
          return card.name.trim();
        }

        lastError = 'UP name not found in API response';
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
    }

    throw new Error(lastError);
  };

  const loadWhitelistUpNames = async () => {
    const ids = [...upWhitelistIds];
    setWhitelistUpInfoById((currentInfo) => {
      const nextInfo = { ...currentInfo };
      ids.forEach((upId) => {
        nextInfo[upId] = {
          name: currentInfo[upId]?.name || null,
          status: 'loading',
        };
      });
      return nextInfo;
    });

    await Promise.all(ids.map(async (upId) => {
      try {
        const name = await fetchUpName(upId);

        setWhitelistUpInfoById((currentInfo) => ({
          ...currentInfo,
          [upId]: { name, status: 'success' },
        }));
      } catch (error) {
        console.warn(`Unable to load name for UP ${upId}:`, error);
        setWhitelistUpInfoById((currentInfo) => ({
          ...currentInfo,
          [upId]: { name: null, status: 'error' },
        }));
      }
    }));
  };

  const openWhitelistModal = () => {
    setIsWhitelistModalOpen(true);
    void loadWhitelistUpNames();
  };

  const handleAiProviderChange = (value: string | null) => {
    const nextProvider: AIProvider = value === 'openai' || value === 'deepseek' ? value : 'gemini';
    const currentModel = String(form.getValues().aiModel || '').trim();
    const nextDefaultModel = getDefaultAiModelForProvider(nextProvider);
    const shouldResetModel =
      !currentModel
      || currentModel.startsWith('gemini-')
      || currentModel.startsWith('gemma-')
      || currentModel.startsWith('gpt-')
      || currentModel.startsWith('deepseek-')
      || currentModel.startsWith('o');

    setAiProvider(nextProvider);
    form.setFieldValue('aiProvider', nextProvider);

    if (shouldResetModel) {
      form.setFieldValue('aiModel', nextDefaultModel);
      setAiModelInput(nextDefaultModel);
    }
  };

  const modelOptions = getModelOptionsByProvider(aiProvider);
  const modelHint = getAiModelHint(aiProvider, aiModelInput);
  const apiBaseUrlPlaceholder = aiProvider === 'openai'
    ? t('enterOpenAiApiBaseUrl')
    : aiProvider === 'deepseek'
      ? t('enterDeepSeekApiBaseUrl')
      : t('enterGeminiApiBaseUrl');
  const apiBaseUrlDescription = aiProvider === 'openai'
    ? t('openAiApiBaseUrlHint')
    : aiProvider === 'deepseek'
      ? t('deepSeekApiBaseUrlHint')
      : t('emptyGeminiApiBaseUrlHint');

  return (
    <>
      <div className="app" style={{ padding: '18px', color: 'inherit' }}>
        <Stack gap="sm">
          <Stack gap="xs">
            <Text size="sm" fw={600}>{t('dataManagement')}</Text>
            <Text size="xs" c="dimmed">{t('backupDescription')}</Text>
            <Text size="xs" c="yellow">{t('configExportContainsApiKey')}</Text>
            <Group gap="xs">
              <Button size="xs" variant="default" onClick={() => void exportBackup()}>
                {t('exportBackup')}
              </Button>
              <Button size="xs" variant="default" onClick={() => backupImportInputRef.current?.click()}>
                {t('importBackup')}
              </Button>
            </Group>
            <input
              ref={backupImportInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(event) => void importBackup(event)}
              style={{ display: 'none' }}
            />
          </Stack>

          <Accordion variant="separated" defaultValue={null}>
            <Accordion.Item value="basic-config">
              <Accordion.Control>{t('basicConfig')}</Accordion.Control>
              <Accordion.Panel>
                <Stack gap="sm">
                  <Switch
                    label={t('autoSkipAds')}
                    labelPosition="left"
                    size="sm"
                    styles={{
                      body: { justifyContent: 'space-between' },
                      trackLabel: { width: '100%' },
                      label: { fontSize: '13px' },
                    }}
                    checked={autoSkip}
                    onChange={(event) => void updateAutoSkip(event.currentTarget.checked)}
                  />
                  <Switch
                    label={t('ignoreVideoLessThan5Minutes')}
                    labelPosition="left"
                    size="sm"
                    styles={{
                      body: { justifyContent: 'space-between' },
                      trackLabel: { width: '100%' },
                      label: { fontSize: '13px' },
                    }}
                    checked={ignoreVideoLessThan5Minutes}
                    onChange={(event) => void updateignoreVideoLessThan5Minutes(event.currentTarget.checked)}
                  />
                  <NumberInput
                    label={t('ignoreVideoMoreThanMinutes')}
                    description={t('ignoreVideoMoreThanMinutesDescription')}
                    min={0}
                    allowNegative={false}
                    decimalScale={0}
                    hideControls
                    value={ignoreVideoMoreThanMinutes || ''}
                    onChange={(value) => {
                      setIgnoreVideoMoreThanMinutes(normalizeIgnoreVideoMoreThanMinutes(value));
                    }}
                    onBlur={() => void updateIgnoreVideoMoreThanMinutes(ignoreVideoMoreThanMinutes)}
                    size="xs"
                  />
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>

            <Accordion.Item value="ai-config">
              <Accordion.Control>{t('aiConfig')}</Accordion.Control>
              <Accordion.Panel>
                <form onSubmit={form.onSubmit(handleSubmit)} onReset={form.onReset}>
                  <Stack gap="sm">
                    <Select
                      key={form.key('aiProvider')}
                      label={t('aiProvider')}
                      placeholder={t('selectAiProvider')}
                      size="xs"
                      data={[
                        { value: 'gemini', label: t('gemini') },
                        { value: 'openai', label: t('openai') },
                        { value: 'deepseek', label: t('deepseek') },
                      ]}
                      value={aiProvider}
                      onChange={handleAiProviderChange}
                    />
                    <Autocomplete
                      key={form.key('aiModel')}
                      label={t('aiModel')}
                      placeholder={t('selectAiModel')}
                      maxDropdownHeight={100}
                      size="xs"
                      data={modelOptions}
                      value={aiModelInput}
                      onChange={(value) => {
                        setAiModelInput(value);
                        form.setFieldValue('aiModel', value);
                      }}
                      description={modelHint?.tone === 'description'
                        ? t(modelHint.messageKey, modelHint.substitutions)
                        : undefined}
                      error={modelHint?.tone === 'warning'
                        ? t(modelHint.messageKey, modelHint.substitutions)
                        : undefined}
                    />
                    <PasswordInput
                      label={t('apiKey')}
                      placeholder={t('enterApiKey')}
                      {...form.getInputProps('apiKey')}
                      size="xs"
                    />
                    <TextInput
                      label={t('apiBaseUrl')}
                      placeholder={apiBaseUrlPlaceholder}
                      description={apiBaseUrlDescription}
                      {...form.getInputProps('apiBaseUrl')}
                      onBlur={(event) => {
                        const normalizedValue = normalizeApiBaseUrl(event.currentTarget.value);
                        form.setFieldValue('apiBaseUrl', normalizedValue);
                      }}
                      size="xs"
                    />
                    <Group justify="flex-end" gap="xs">
                      <Button type="submit" size="xs" disabled={!form.isDirty()}>
                        {t('save')}
                      </Button>
                    </Group>
                  </Stack>
                </form>
              </Accordion.Panel>
            </Accordion.Item>

            <Accordion.Item value="whitelist">
              <Accordion.Control>{t('whitelistTab')}</Accordion.Control>
              <Accordion.Panel>
                <Stack gap="sm">
                  <Text size="sm">{t('whitelistDescription')}</Text>
                  <form onSubmit={addUpWhitelistId}>
                    <Group align="flex-end" gap="xs" wrap="nowrap">
                      <TextInput
                        label={t('upId')}
                        placeholder={t('enterUpId')}
                        value={upWhitelistInput}
                        error={upWhitelistInputError}
                        onChange={(event) => {
                          setUpWhitelistInput(event.currentTarget.value);
                          if (upWhitelistInputError) {
                            setUpWhitelistInputError(null);
                          }
                        }}
                        style={{ flex: 1 }}
                        size="xs"
                      />
                      <Button type="submit" size="xs">{t('add')}</Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        disabled={upWhitelistIds.length === 0}
                        onClick={openWhitelistModal}
                      >
                        {t('whitelistAll')}
                      </Button>
                    </Group>
                  </form>
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        </Stack>
      </div>

      <Modal
        opened={isWhitelistModalOpen}
        onClose={() => setIsWhitelistModalOpen(false)}
        title={t('whitelistModalTitle')}
        size="lg"
        centered
      >
        {upWhitelistIds.length === 0 ? (
          <Text size="sm" c="dimmed">{t('emptyWhitelist')}</Text>
        ) : (
          <Stack gap="xs" style={{ maxHeight: '360px', overflowY: 'auto' }}>
            {upWhitelistIds.map((upId) => {
              const upInfo = whitelistUpInfoById[upId];
              const name = upInfo?.status === 'success'
                ? upInfo.name
                : upInfo?.status === 'loading'
                  ? t('loading')
                  : t('upNameLoadFailed');

              return (
                <Group key={upId} justify="space-between" wrap="nowrap">
                  <Stack gap={0} style={{ minWidth: 0 }}>
                    <Text size="sm" fw={500} truncate="end">{name}</Text>
                    <Text size="xs" c="dimmed">{t('upId')}: {upId}</Text>
                  </Stack>
                  <Group gap={0} wrap="nowrap">
                    <Button
                      component="a"
                      href={`https://space.bilibili.com/${upId}`}
                      target="_blank"
                      size="compact-xs"
                      variant="subtle"
                    >
                      {t('openSpace')}
                    </Button>
                    <Button
                      color="red"
                      variant="subtle"
                      size="compact-xs"
                      onClick={() => void removeUpWhitelistId(upId)}
                    >
                      {t('remove')}
                    </Button>
                  </Group>
                </Group>
              );
            })}
          </Stack>
        )}
      </Modal>
    </>
  );
};

export default App;
