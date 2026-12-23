import { SetStore } from '../core/SetStore.js';
import { ValidationUtils } from '../core/validation.js';
import { t } from '../core/i18n.js';

// Background Service Worker
export class Service {
  constructor(configService = new SetStore()) {
    this.configService = configService;
    this.isInitialized = false;
    this.readyPromise = null;
    this._configTaskTail = Promise.resolve();
  }

  enqueueConfigTask(task) {
    const result = this._configTaskTail.then(task);
    this._configTaskTail = result.catch(() => {});
    return result;
  }

  serializeProfile(profile) {
    const canonical = typeof profile?.toJSON === 'function'
      ? profile.toJSON()
      : { ...(profile || {}) };
    return {
      ...canonical,
      // Keep the popup message boundary compatible during the schema
      // migration. Storage remains canonical and never writes these aliases.
      enabled: typeof profile?.enabled === 'boolean'
        ? profile.enabled
        : !!canonical.active,
      headers: Array.isArray(profile?.headers)
        ? profile.headers.map(header => ({ ...header }))
        : [],
      conditions: Array.isArray(profile?.conditions)
        ? profile.conditions.map(condition => ({ ...condition }))
        : []
    };
  }

  serializeProfileState(state) {
    return {
      ...state,
      sets: (state?.sets || []).map(set => this.serializeProfile(set))
    };
  }

  // Init
  async init() {
    try {
      // Register listeners synchronously. A Manifest V3 worker can be started
      // by the very message it needs to handle; waiting for storage first
      // creates a window where Chrome sees no receiving end.
      this.readyPromise = this.configService.init();
      this.setupEventListeners();
      await this.readyPromise;
      // Sync enabled configs to DNR rules on startup
      try {
        await this.configService.updateNetworkRules();
      } catch (e) {
        console.warn('Initial rule sync failed (will retry on changes):', e?.message || e);
      }
      await this.updateActionState();
      this.isInitialized = true;
      console.log('HeaderKit background started');
    } catch (error) {
      console.error('Background init failed:', error);
    }
  }

  // Events
  setupEventListeners() {
    // onInstalled
    chrome.runtime.onInstalled.addListener((details) => {
      this.handleInstall(details);
    });

    // messaging
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message, sender, sendResponse);
      return true; // keep channel open
    });

    // storage changes
    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'local' && changes.configs) {
        this.enqueueConfigTask(() => this.handleConfigsChanged())
          .catch(error => console.error('Handle config change failed:', error));
      }
    });

  }

  // Install/update
  async handleInstall(details) {
    if (this.readyPromise) {
      await this.readyPromise.catch(() => {});
    }
    if (details.reason === 'install') {
      console.log('HeaderKit first install');
      // create default config
      try {
        await this.enqueueConfigTask(() => this.createDefaultConfig());
      } catch (error) {
        console.error('Failed to create default config:', error);
      }

    } else if (details.reason === 'update') {
      console.log('HeaderKit updated to version:', chrome.runtime.getManifest().version);
    }
  }

  // Default config
  async createDefaultConfig() {
    const defaultConfig = {
      name: 'Default',
      active: false,
      headers: [],
      scope: { type: 'all', value: '' }
    };

    await this.configService.addSet(defaultConfig);
  }

  // Messaging handler
  async handleMessage(message, sender, sendResponse) {
    try {
      // ensure configs are loaded before serving messages like getConfigs
      if (this.readyPromise) {
        await this.readyPromise.catch(() => {});
      }
      const { action, data } = message;

      switch (action) {
      case 'getSets':
      case 'getConfigs': {
        const configs = await this.enqueueConfigTask(() => this.configService.getSets());
        sendResponse({
          success: true,
          data: configs.map(config => this.serializeProfile(config))
        });
        break;
      }

      case 'getState': {
        const state = await this.enqueueConfigTask(() => this.configService.getState());
        sendResponse({
          success: true,
          data: this.serializeProfileState(state)
        });
        break;
      }

      case 'setShowNotes': {
        const preference = await this.enqueueConfigTask(() =>
          this.configService.setShowNotes(data?.showNotes)
        );
        sendResponse({ success: true, data: preference });
        break;
      }

      case 'setTheme': {
        const preference = await this.enqueueConfigTask(() =>
          this.configService.setTheme(data?.theme)
        );
        sendResponse({ success: true, data: preference });
        break;
      }

      case 'addSet': {
        const newConfig = await this.enqueueConfigTask(async () => {
          const added = await this.configService.addSet(data);
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          return added;
        });
        sendResponse({
          success: true,
          data: this.serializeProfile(newConfig)
        });
        break;
      }

      case 'updateSet': {
        const updatedConfig = await this.enqueueConfigTask(async () => {
          const updated = await this.configService.updateSet(data.id, data.config);
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          return updated;
        });
        sendResponse({
          success: true,
          data: this.serializeProfile(updatedConfig)
        });
        break;
      }

      case 'toggleSet': {
        const toggledConfig = await this.enqueueConfigTask(async () => {
          const toggled = await this.configService.toggleSet(data.id, data.enabled);
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          return toggled;
        });
        sendResponse({
          success: true,
          data: this.serializeProfile(toggledConfig)
        });
        break;
      }

      case 'createSet': {
        const profile = await this.enqueueConfigTask(async () => {
          const created = await this.configService.createSet();
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          return created;
        });
        sendResponse({ success: true, data: this.serializeProfile(profile) });
        break;
      }

      case 'duplicateSet': {
        const profile = await this.enqueueConfigTask(async () => {
          const duplicate = await this.configService.duplicateSet(data.id);
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          return duplicate;
        });
        sendResponse({ success: true, data: this.serializeProfile(profile) });
        break;
      }

      case 'deleteSet': {
        const deleted = await this.enqueueConfigTask(async () => {
          const removed = await this.configService.deleteSet(data.id);
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          return removed;
        });
        sendResponse({
          success: true,
          data: {
            deletedId: deleted.id,
            state: this.serializeProfileState(this.configService.getState())
          }
        });
        break;
      }

      case 'selectSet': {
        const state = await this.enqueueConfigTask(() =>
          this.configService.selectSet(data.id)
        );
        sendResponse({
          success: true,
          data: this.serializeProfileState(state)
        });
        break;
      }

      case 'importSet': {
        const imported = await this.enqueueConfigTask(async () => {
          const result = await this.configService.importSet(data);
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          if (result.id) await this.configService.selectSet(result.id);
          if ((result.headers || []).some(header => String(header.note || '').trim())) {
            await this.configService.revealImportedComments?.(result);
          }
          return result;
        });
        sendResponse({ success: true, data: this.serializeProfile(imported) });
        break;
      }

      case 'importSets': {
        const state = await this.enqueueConfigTask(async () => {
          const result = await this.configService.importSets(
            data?.sets,
            data?.resolutions
          );
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          return result;
        });
        sendResponse({
          success: true,
          data: this.serializeProfileState(state)
        });
        break;
      }

      case 'undoImport': {
        const state = await this.enqueueConfigTask(async () => {
          const result = await this.configService.undoImport();
          await this.configService.updateNetworkRules();
          await this.updateActionState();
          return result;
        });
        sendResponse({
          success: true,
          data: this.serializeProfileState(state)
        });
        break;
      }

      default:
        sendResponse({
          success: false,
          error: `Unknown action: ${action}`
        });
      }

    } catch (error) {
      console.error('Handle message failed:', error);
      sendResponse({
        success: false,
        error: error.message
      });
    }
  }

  // On configs changed
  async handleConfigsChanged() {
    try {
      // reload configs
      await this.configService.loadSets();
      // sync rules
      try {
        await this.configService.updateNetworkRules();
      } catch (e) {
        console.warn('Rule update after change failed:', e?.message || e);
      }
      await this.updateActionState();
    } catch (error) {
      console.error('Handle config change failed:', error);
    }
  }

  // Update toolbar icon and title to reflect active/paused state
  async updateActionState() {
    try {
      const configs = this.configService.getSets();
      const enabledHeadersCount = configs
        .filter(c => c.active)
        .flatMap(c => c.headers || [])
        .filter(h =>
          h
          && h.enabled !== false
          && !ValidationUtils.validateHeaderName(h.name).length
          && !ValidationUtils.validateHeaderValue(h.value).length
        ).length;

      const isActive = enabledHeadersCount > 0;
      const title = isActive
        ? t('actionTitleActive', enabledHeadersCount)
        : t('actionTitleReady');
      await chrome.action.setBadgeText({ text: '' });
      await chrome.action.setTitle({ title });

      const basePath = 'icons';
      const paths = isActive
        ? { 16: `${basePath}/icon16.png`, 32: `${basePath}/icon32.png`, 48: `${basePath}/icon48.png`, 128: `${basePath}/icon128.png` }
        : { 16: `${basePath}/icon16_gray.png`, 32: `${basePath}/icon32_gray.png`, 48: `${basePath}/icon48_gray.png`, 128: `${basePath}/icon128_gray.png` };
      await chrome.action.setIcon({ path: paths });
    } catch (e) {
      console.warn('updateActionState failed:', e?.message || e);
    }
  }
}
