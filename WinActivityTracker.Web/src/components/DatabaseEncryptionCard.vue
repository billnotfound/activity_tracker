<!--
  Database tab: enable/disable page-level database encryption.
  Enabling only writes the key sidecar and the setting; the actual in-place
  rekey happens on the next start (same restart contract as compression).
-->
<template>
  <div class="encryption-card">
    <h3 class="section-title">{{ t('settings.database.encryption') }}</h3>
    <p class="help-text">{{ t('settings.database.encryptionHelp') }}</p>
    <p v-if="status.locked" class="help-text">{{ t('settings.database.encryptionLocked') }}</p>
    <UiNotice v-if="notice" :tone="noticeTone">{{ notice }}</UiNotice>

    <div class="button-row">
      <button
        v-if="!status.enabled"
        class="p-button"
        :disabled="busy"
        @click="openDialog('enable')"
      >{{ t('settings.database.enableEncryption') }}</button>
      <button
        v-else
        class="p-button p-button-secondary"
        :disabled="busy"
        @click="openDialog('disable')"
      >{{ t('settings.database.disableEncryption') }}</button>
    </div>

    <Teleport to="body">
    <div v-if="dialog" class="enc-modal-backdrop" @click.self="closeDialog">
      <div class="enc-modal" role="dialog" aria-modal="true">
        <h4 class="enc-title">
          {{ dialog === 'enable' ? t('settings.database.enableEncryption') : t('settings.database.disableEncryption') }}
        </h4>

        <template v-if="recoveryCode">
          <p class="help-text">{{ t('settings.database.recoveryCodeHelp') }}</p>
          <pre class="enc-recovery-code">{{ recoveryCode }}</pre>
          <div class="button-row">
            <button class="p-button" @click="closeDialog">{{ t('settings.database.savedRecoveryCode') }}</button>
          </div>
        </template>

        <template v-else>
          <p class="help-text">{{ t('settings.database.encryptionPasswordHelp') }}</p>
          <input
            ref="passwordInput"
            v-model="password"
            type="password"
            class="memphis-text-input"
            :placeholder="t('settings.database.encryptionPassword')"
            autocomplete="new-password"
          />
          <input
            v-if="dialog === 'enable'"
            v-model="passwordConfirm"
            type="password"
            class="memphis-text-input"
            :placeholder="t('settings.database.encryptionPasswordConfirm')"
            autocomplete="new-password"
          />
          <p v-if="error" class="enc-error">{{ error }}</p>
          <div class="button-row">
            <button class="p-button" :disabled="busy" @click="submit">
              {{ busy ? t('common.saving') : t('common.save') }}
            </button>
            <button class="p-button p-button-secondary" :disabled="busy" @click="closeDialog">
              {{ t('common.cancel') }}
            </button>
          </div>
        </template>
      </div>
    </div>
    </Teleport>
  </div>
</template>

<script setup>
import { inject, nextTick, onMounted, ref } from 'vue'
import { useI18n } from '../i18n/index.js'
import UiNotice from './UiNotice.vue'

const { t } = useI18n()
const apiBase = inject('apiBase') ?? ''

const status = ref({ enabled: false, locked: false, encryptionActive: false })
const dialog = ref('')
const password = ref('')
const passwordConfirm = ref('')
const error = ref('')
const notice = ref('')
const noticeTone = ref('info')
const busy = ref(false)
const recoveryCode = ref('')
const passwordInput = ref(null)

async function loadStatus() {
  try {
    const response = await fetch(`${apiBase}/api/encryption/status`, { cache: 'no-store' })
    if (response.ok) status.value = await response.json()
  } catch {
    // Leave the previous state; the next mount/poll retries.
  }
}

function openDialog(kind) {
  dialog.value = kind
  password.value = ''
  passwordConfirm.value = ''
  error.value = ''
  recoveryCode.value = ''
  nextTick(() => passwordInput.value?.focus())
}

function closeDialog() {
  dialog.value = ''
  password.value = ''
  passwordConfirm.value = ''
  error.value = ''
  recoveryCode.value = ''
}

async function submit() {
  if (busy.value) return
  error.value = ''

  if (password.value.length < 8) {
    error.value = t('settings.database.encryptionPasswordTooShort')
    return
  }
  if (dialog.value === 'enable' && password.value !== passwordConfirm.value) {
    error.value = t('settings.database.encryptionPasswordMismatch')
    return
  }

  busy.value = true
  try {
    const path = dialog.value === 'enable' ? '/api/encryption/enable' : '/api/encryption/disable'
    const response = await fetch(`${apiBase}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: password.value }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      error.value = t(`settings.database.encryptionError.${data.code || 'failed'}`)
      return
    }

    if (dialog.value === 'enable') {
      recoveryCode.value = data.recoveryCode || ''
      notice.value = t('settings.database.encryptionRestart')
      noticeTone.value = 'warning'
      await loadStatus()
    } else {
      closeDialog()
      notice.value = t('settings.database.encryptionRestart')
      noticeTone.value = 'warning'
      await loadStatus()
    }
  } catch {
    error.value = t('settings.database.encryptionError.failed')
  } finally {
    busy.value = false
  }
}

onMounted(loadStatus)
</script>
