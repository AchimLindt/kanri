<!-- SPDX-FileCopyrightText: Copyright (c) 2022-2026 trobonox <hello@trobo.dev>, gitoak, AchimLindt -->
<!-- -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
Kanri is an offline Kanban board app made using Tauri and Nuxt.
Copyright (C) 2022-2026 trobonox <hello@trobo.dev>

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>. -->

<template>
  <main id="settings" class="overflow-auto pl-8 pt-6">
    <ModalConfirmation
      v-show="deleteBoardModalVisible"
      :close-button-text="$t('general.cancelAction')"
      :confirm-button-text="
        $t('pages.settings.deleteAllDataConfirmationAction')
      "
      :description="$t('pages.settings.deleteAllDataConfirmationDescription')"
      :title="$t('pages.settings.deleteAllDataConfirmationHeading')"
      @closeModal="deleteBoardModalVisible = false"
      @confirmAction="deleteAllData"
    />

    <h1 class="text-4xl font-bold">
      {{ $t("pages.settings.settingsHeading") }}
    </h1>
    <span class="text-dim-3">{{
      $t("pages.settings.settingsHeadingSubtext")
    }}</span>

    <section id="theme-settings">
      <h2 class="mb-2 mt-6 text-2xl font-bold">
        {{ $t("pages.settings.sectionThemeHeading") }}
      </h2>
      <div v-if="!theme.autoThemeEnabled" id="theme-selection" class="flex flex-row gap-4">
        <div
          class="bg-elevation-1 bg-elevation-2-hover flex min-w-36 cursor-pointer flex-col items-center justify-center rounded-md p-2 text-xl font-semibold"
          @click="setTheme('light')"
        >
          <SunIcon :class="themeIconClass('light')" class="size-8" />
          <label class="cursor-pointer" for="light-mode-icon">{{
            $t("pages.settings.lightThemeOption")
          }}</label>
        </div>

        <div
          class="bg-elevation-1 bg-elevation-2-hover flex min-w-36 cursor-pointer flex-col items-center justify-center rounded-md p-2 text-xl font-semibold"
          @click="setTheme('dark')"
        >
          <MoonIcon :class="themeIconClass('dark')" class="size-8" />
          <label class="cursor-pointer" for="dark-mode-icon">{{
            $t("pages.settings.darkThemeOption")
          }}</label>
        </div>

        <div
          class="bg-elevation-1 bg-elevation-2-hover flex min-w-36 cursor-pointer flex-col items-center justify-center rounded-md p-2 text-xl font-semibold"
          @click="setTheme('catppuccin')"
        >
          <IconCatppuccin
            :class="themeIconClass('catppuccin')"
            class="size-8"
          />
          <label class="cursor-pointer" for="catppuccin-mode-icon">{{
            $t("pages.settings.catppuccinThemeOption")
          }}</label>
        </div>

        <div
          class="bg-elevation-1 bg-elevation-2-hover flex min-w-36 cursor-pointer flex-col items-center justify-center rounded-md p-2 text-xl font-semibold"
          @click="setTheme('custom')"
        >
          <SwatchIcon :class="themeIconClass('custom')" class="size-8" />
          <label class="cursor-pointer" for="custom-mode-icon">{{
            $t("pages.settings.customThemeOption")
          }}</label>
        </div>
      </div>

      <button v-if="!theme.autoThemeEnabled" class="text-dim-3 transition-button mt-2" @click="$router.go(0)">
        {{ $t("pages.settings.colorResetText")
        }}<span class="underline">{{
          $t("pages.settings.colorResetLink")
        }}</span
        >.
      </button>

      <div class="mt-3">
        <div class="mt-4 flex w-[48rem] flex-row items-start justify-between">
          <span
            class="text-lg"
          >
            {{ $t("pages.settings.setThemeAuto") }}
          </span>
          <SwitchRoot
            v-model:checked="theme.autoThemeEnabled"
            class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
            @update:checked="setTheme('auto')"
          >
            <SwitchThumb
              class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
            />
          </SwitchRoot>
        </div>
      </div>

      <div v-if="themeEditorDisplayed" class="mt-6 text-lg">
        <h3 class="mb-2 font-semibold">
          {{ $t("pages.settings.customThemeEditorHeading") }}
        </h3>
        <CustomThemeEditor />
        <h3 class="font-semibold">
          {{ $t("pages.settings.customThemeImportHeading") }}
        </h3>
        <span class="text-dim-2 text-base">{{
          $t("pages.settings.customThemeImportHeadingSubtext")
        }}</span>
        <div class="my-2 flex flex-row gap-2">
          <button
            class="bg-elevation-1 bg-elevation-2-hover border-accent flex cursor-pointer flex-row items-center gap-2 rounded-md border border-dotted px-4 py-1"
            @click="importThemeFromJson"
          >
            <ArrowDownTrayIcon class="size-4" />
            {{ $t("general.importAction") }}
          </button>
          <button
            class="bg-elevation-1 bg-elevation-2-hover border-accent flex cursor-pointer flex-row items-center gap-2 rounded-md border border-dotted px-4 py-1"
            @click="exportThemeToJson"
          >
            <ArrowUpTrayIcon class="size-4" />
            {{ $t("general.exportAction") }}
          </button>
        </div>
      </div>
    </section>

    <section id="kanban-settings">
      <h2 class="mt-8 text-2xl font-bold">
        {{ $t("pages.settings.preferencesHeading") }}
      </h2>
      <span class="text-dim-3 mb-2">{{
        $t("pages.settings.preferencesSubtext")
      }}</span>

      <div class="mt-4 flex w-[48rem] flex-row items-start justify-between">
        <div>
          <h3 class="text-lg">
            {{ $t("pages.settings.preferencesZoomHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.preferencesZoomSubtext") }}
          </span>
        </div>
        <KanbanZoomAdjustment />
      </div>

      <div class="mt-4 flex w-[48rem] flex-row items-start justify-between">
        <div>
          <h3 class="text-lg">
            {{ $t("pages.settings.preferencesAddToTopButtonHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.preferencesAddToTopButtonSubtext") }}
          </span>
        </div>
        <SwitchRoot
          v-model:checked="globalSettingsStore.addToTopOfColumnButtonEnabled"
          class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
          @update:checked="(val) => globalSettingsStore.setAddToTopOfColumnButtonEnabled(val)"
        >
          <SwitchThumb
            class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
          />
        </SwitchRoot>
      </div>

      <div class="mt-4 flex w-[48rem] flex-row items-start justify-between">
        <div>
          <h3 class="text-lg">
            {{ $t("pages.settings.preferencesDisplayNumberOfCardsHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.preferencesDisplayNumberOfCardsSubtext") }}
          </span>
        </div>
        <SwitchRoot
          v-model:checked="globalSettingsStore.displayColumnCardCountEnabled"
          class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
          @update:checked="(val) => globalSettingsStore.setDisplayColumnCardCountEnabled(val)"
        >
          <SwitchThumb
            class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
          />
        </SwitchRoot>
      </div>

      <div class="mt-4 flex w-[48rem] flex-row items-start justify-between">
        <div>
          <h3 class="text-lg">
            {{ $t("pages.settings.preferencesDefaultRelativeDueDatesHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.preferencesDefaultRelativeDueDatesSubtext") }}
          </span>
        </div>
        <SwitchRoot
          v-model:checked="globalSettingsStore.defaultRelativeDueDatesEnabled"
          class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
          @update:checked="(val) => globalSettingsStore.setDefaultRelativeDueDatesEnabled(val)"
        >
          <SwitchThumb
            class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
          />
        </SwitchRoot>
      </div>

      <div class="mt-4 flex w-[48rem] flex-col">
        <h3 class="text-lg">
          {{ $t("pages.settings.preferencesMarkdownFolderHeading") }}
        </h3>
        <span class="text-dim-2">
          {{ $t("pages.settings.preferencesMarkdownFolderSubtext") }}
        </span>
        <div class="mt-2 flex flex-row items-center gap-2">
          <span
            class="text-dim-3 text-no-overflow min-w-0 flex-1"
            :title="globalSettingsStore.markdownDocumentsFolder"
          >
            {{
              globalSettingsStore.markdownDocumentsFolder ||
                $t("pages.settings.preferencesMarkdownFolderNotSet")
            }}
          </span>
          <button
            class="bg-elevation-2 bg-elevation-3-hover transition-button shrink-0 rounded-md px-3 py-1"
            @click="chooseMarkdownDocumentsFolder"
          >
            {{ $t("pages.settings.preferencesMarkdownFolderChoose") }}
          </button>
          <button
            v-if="globalSettingsStore.markdownDocumentsFolder"
            class="bg-elevation-2 bg-elevation-3-hover transition-button shrink-0 rounded-md px-3 py-1"
            @click="globalSettingsStore.setMarkdownDocumentsFolder('')"
          >
            {{ $t("pages.settings.preferencesMarkdownFolderClear") }}
          </button>
        </div>
      </div>

      <div class="mt-4 flex w-[48rem] flex-row items-start justify-between gap-4">
        <div>
          <h3 class="text-lg">
            {{ $t("pages.settings.preferencesArchiveAfterDaysHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.preferencesArchiveAfterDaysSubtext") }}
          </span>
        </div>
        <label class="flex shrink-0 flex-row items-center gap-2">
          <input
            :value="globalSettingsStore.archiveAfterDays"
            class="bg-elevation-2 border-elevation-3 w-24 rounded-md border px-2 py-1"
            type="number"
            min="1"
            step="1"
            @change="onArchiveAfterDaysChanged"
          >
          <span>{{ $t("pages.settings.preferencesArchiveAfterDaysUnit") }}</span>
        </label>
      </div>

      <div class="mt-4 flex w-[48rem] flex-row items-start justify-between gap-4">
        <div>
          <h3 class="text-lg">
            {{ $t("pages.settings.preferencesReminderLeadTimeHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.preferencesReminderLeadTimeSubtext") }}
          </span>
        </div>
        <select
          :value="globalSettingsStore.reminderLeadTime"
          class="bg-elevation-2 border-elevation-3 shrink-0 cursor-pointer rounded-md border px-2 py-1"
          @change="onReminderLeadTimeChanged"
        >
          <option value="none">
            {{ $t("pages.settings.preferencesReminderLeadTimeNone") }}
          </option>
          <option value="1d">
            {{ $t("pages.settings.preferencesReminderLeadTime1d") }}
          </option>
          <option value="3d">
            {{ $t("pages.settings.preferencesReminderLeadTime3d") }}
          </option>
          <option value="7d">
            {{ $t("pages.settings.preferencesReminderLeadTime7d") }}
          </option>
        </select>
      </div>

      <div class="mt-4 flex w-[48rem] flex-row items-start justify-between gap-4">
        <div>
          <h3 class="text-lg">
            {{ $t("pages.settings.preferencesStartPageHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.preferencesStartPageSubtext") }}
          </span>
        </div>
        <select
          :value="globalSettingsStore.startPage"
          class="bg-elevation-2 border-elevation-3 shrink-0 cursor-pointer rounded-md border px-2 py-1"
          @change="onStartPageChanged"
        >
          <option value="boards">
            {{ $t("pages.settings.preferencesStartPageBoards") }}
          </option>
          <option value="today">
            {{ $t("pages.settings.preferencesStartPageToday") }}
          </option>
        </select>
      </div>
    </section>

    <section id="tray-settings">
      <h2 class="mb-2 mt-8 text-2xl font-bold">
        {{ $t("pages.settings.trayHeading") }}
      </h2>

      <div class="flex flex-col gap-4">
        <div class="flex w-[48rem] flex-row items-start justify-between gap-4">
          <div>
            <h3 class="text-lg">
              {{ $t("pages.settings.trayMinimizeToTrayHeading") }}
            </h3>
            <span class="text-dim-2">
              {{ $t("pages.settings.trayMinimizeToTraySubtext") }}
            </span>
          </div>
          <SwitchRoot
            v-model:checked="globalSettingsStore.minimizeToTray"
            class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] shrink-0 cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
            @update:checked="(val) => globalSettingsStore.setMinimizeToTray(val)"
          >
            <SwitchThumb
              class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
            />
          </SwitchRoot>
        </div>

        <div class="flex w-[48rem] flex-col">
          <h3 class="text-lg">
            {{ $t("pages.settings.trayShortcutHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.trayShortcutSubtext") }}
          </span>
          <div class="mt-2 flex flex-row items-center gap-2">
            <input
              v-model="shortcutDraft"
              class="bg-elevation-2 border-elevation-3 w-72 rounded-md border px-2 py-1"
              type="text"
              spellcheck="false"
              :placeholder="DEFAULT_QUICK_CAPTURE_SHORTCUT"
              @change="onShortcutChanged"
              @keydown.enter.prevent="onShortcutChanged"
            >
            <button
              v-if="globalSettingsStore.quickCaptureShortcut !== DEFAULT_QUICK_CAPTURE_SHORTCUT"
              class="bg-elevation-2 bg-elevation-3-hover transition-button shrink-0 rounded-md px-3 py-1"
              @click="resetShortcut"
            >
              {{ $t("pages.settings.trayShortcutReset") }}
            </button>
          </div>
          <span
            v-if="shortcutValidationError"
            class="mt-1 text-red-500"
          >
            {{ shortcutValidationError }}
          </span>
          <span
            v-else-if="globalSettingsStore.quickCaptureShortcutError && globalSettingsStore.quickCaptureShortcut"
            class="mt-1 text-red-500"
          >
            {{ $t("pages.settings.trayShortcutRegisterError") }}
          </span>
        </div>

        <div class="flex w-[48rem] flex-col">
          <h3 class="text-lg">
            {{ $t("pages.settings.trayInboxHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.trayInboxSubtext") }}
          </span>
          <div class="mt-2 flex flex-row items-center gap-2">
            <span class="text-dim-3 text-no-overflow min-w-0 flex-1">
              {{ quickCaptureInboxLabel }}
            </span>
            <button
              v-if="globalSettingsStore.quickCaptureBoardId || globalSettingsStore.quickCaptureColumnId"
              class="bg-elevation-2 bg-elevation-3-hover transition-button shrink-0 rounded-md px-3 py-1"
              @click="globalSettingsStore.setQuickCaptureInbox('', '')"
            >
              {{ $t("pages.settings.trayInboxReset") }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <section id="local-api-settings">
      <h2 class="mb-2 mt-8 text-2xl font-bold">
        {{ $t("pages.settings.localApiHeading") }}
      </h2>

      <div class="flex flex-col gap-4">
        <div class="flex w-[48rem] flex-row items-start justify-between gap-4">
          <div>
            <h3 class="text-lg">
              {{ $t("pages.settings.localApiEnabledHeading") }}
            </h3>
            <span class="text-dim-2">
              {{ $t("pages.settings.localApiEnabledSubtext") }}
            </span>
            <span
              v-if="globalSettingsStore.localApiStatus.running"
              class="text-dim-3 mt-1 block"
            >
              {{ $t("pages.settings.localApiStatusRunning", { url: globalSettingsStore.localApiStatus.url }) }}
            </span>
            <span
              v-else-if="globalSettingsStore.localApiEnabled && globalSettingsStore.localApiStatus.error"
              class="mt-1 block text-red-500"
            >
              {{ $t("pages.settings.localApiStatusError", { error: globalSettingsStore.localApiStatus.error }) }}
            </span>
          </div>
          <SwitchRoot
            v-model:checked="globalSettingsStore.localApiEnabled"
            class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] shrink-0 cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
            @update:checked="(val) => globalSettingsStore.setLocalApiEnabled(val)"
          >
            <SwitchThumb
              class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
            />
          </SwitchRoot>
        </div>

        <div class="flex w-[48rem] flex-col">
          <h3 class="text-lg">
            {{ $t("pages.settings.localApiPortHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.localApiPortSubtext") }}
          </span>
          <input
            :value="globalSettingsStore.localApiPort"
            class="bg-elevation-2 border-elevation-3 mt-2 w-32 rounded-md border px-2 py-1"
            type="number"
            min="1024"
            max="65535"
            @change="onLocalApiPortChanged"
          >
        </div>

        <div class="flex w-[48rem] flex-col">
          <h3 class="text-lg">
            {{ $t("pages.settings.localApiTokenHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.localApiTokenSubtext") }}
          </span>
          <div class="mt-2 flex flex-row items-center gap-2">
            <code class="bg-elevation-2 text-no-overflow min-w-0 flex-1 rounded-md px-2 py-1 text-sm">
              {{ localApiTokenVisible ? globalSettingsStore.localApiToken : "•".repeat(32) }}
            </code>
            <button
              class="bg-elevation-2 bg-elevation-3-hover transition-button shrink-0 rounded-md px-3 py-1"
              @click="localApiTokenVisible = !localApiTokenVisible"
            >
              {{ localApiTokenVisible ? $t("pages.settings.localApiHide") : $t("pages.settings.localApiShow") }}
            </button>
            <button
              class="bg-elevation-2 bg-elevation-3-hover transition-button shrink-0 rounded-md px-3 py-1"
              @click="copyLocalApiText('token', globalSettingsStore.localApiToken)"
            >
              {{ localApiCopied === "token" ? $t("pages.settings.localApiCopied") : $t("pages.settings.localApiCopy") }}
            </button>
            <button
              class="bg-elevation-2 bg-elevation-3-hover transition-button shrink-0 rounded-md px-3 py-1"
              @click="globalSettingsStore.regenerateLocalApiToken()"
            >
              {{ $t("pages.settings.localApiRegenerate") }}
            </button>
          </div>
        </div>

        <div class="flex w-[48rem] flex-col">
          <h3 class="text-lg">
            {{ $t("pages.settings.localApiMcpHeading") }}
          </h3>
          <span class="text-dim-2">
            {{ $t("pages.settings.localApiMcpSubtext") }}
          </span>
          <div class="mt-2 flex flex-row items-start gap-2">
            <code class="bg-elevation-2 min-w-0 flex-1 break-all rounded-md px-2 py-1 text-sm">
              {{ localApiMcpCommand(localApiTokenVisible ? globalSettingsStore.localApiToken : "<token>") }}
            </code>
            <button
              class="bg-elevation-2 bg-elevation-3-hover transition-button shrink-0 rounded-md px-3 py-1"
              @click="copyLocalApiText('mcp', localApiMcpCommand(globalSettingsStore.localApiToken))"
            >
              {{ localApiCopied === "mcp" ? $t("pages.settings.localApiCopied") : $t("pages.settings.localApiCopy") }}
            </button>
          </div>
          <span
            v-if="globalSettingsStore.localApiStatus.discoveryFile"
            class="text-dim-3 mt-1"
          >
            {{ $t("pages.settings.localApiDiscoveryHint", { file: globalSettingsStore.localApiStatus.discoveryFile }) }}
          </span>
        </div>
      </div>
    </section>

    <section id="miscellaneous-settings">
      <h2 class="mb-2 mt-8 text-2xl font-bold">
        {{ $t("pages.settings.miscellaneousHeading") }}
      </h2>

      <div class="flex flex-col gap-4">
        <div class="flex w-[48rem] flex-row items-start justify-between">
          <div>
            <h3 class="text-lg">
              {{ $t("pages.settings.languageSelectorHeading") }}
              <span class="text-dim-3 text-sm">{{
                locale != "en" ? "(Language)" : ""
              }}</span>
            </h3>
            <span class="text-dim-2">
              {{ $t("pages.settings.languageSelectorSubtext") }}
            </span>
          </div>
          <LanguageSelector />
        </div>

        <div class="flex w-[48rem] flex-row items-start justify-between">
          <div>
            <h3 class="text-lg">
              {{ $t("pages.settings.miscellaneousAnimationsHeading") }}
            </h3>
            <span class="text-dim-2">
              {{ $t("pages.settings.miscellaneousAnimationsSubtext") }}
            </span>
          </div>
          <SwitchRoot
            v-model:checked="globalSettingsStore.animationsEnabled"
            class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
            @update:checked="(val) => globalSettingsStore.setAnimationsEnabled(val)"
          >
            <SwitchThumb
              class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
            />
          </SwitchRoot>
        </div>

        <div class="flex w-[48rem] flex-row items-start justify-between">
          <div>
            <h3 class="text-lg">
              {{ $t("pages.settings.miscellaneousDisableSpellcheckHeading") }}
            </h3>
            <span class="text-dim-2">
              {{ $t("pages.settings.miscellaneousDisableSpellcheckSubtext") }}
            </span>
          </div>
          <SwitchRoot
            v-model:checked="globalSettingsStore.disableSpellcheck"
            class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
            @update:checked="(val) => globalSettingsStore.setDisableSpellcheck(val)"
          >
            <SwitchThumb
              class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
            />
          </SwitchRoot>
        </div>

        <div class="flex w-[48rem] flex-row items-start justify-between">
          <div>
            <h3 class="text-lg">
              {{ $t("pages.settings.miscellaneousAutostartHeading") }}
            </h3>
            <span class="text-dim-2">
              {{ $t("pages.settings.miscellaneousAutostartSubtext") }}
            </span>
          </div>
          <SwitchRoot
            v-model:checked="globalSettingsStore.autostartEnabled"
            class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
            @update:checked="(val) => globalSettingsStore.setAutostartEnabled(val)"
          >
            <SwitchThumb
              class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
            />
          </SwitchRoot>
        </div>

        <div class="flex w-[48rem] flex-row items-start justify-between gap-4">
          <div>
            <h3 class="text-lg">
              {{ $t("pages.settings.miscellaneousStartMinimizedHeading") }}
            </h3>
            <span class="text-dim-2">
              {{ $t("pages.settings.miscellaneousStartMinimizedSubtext") }}
            </span>
          </div>
          <SwitchRoot
            v-model:checked="globalSettingsStore.startMinimized"
            class="bg-elevation-2 bg-accent-checked relative flex h-[24px] w-[42px] shrink-0 cursor-pointer rounded-full shadow-sm focus-within:outline focus-within:outline-black"
            @update:checked="(val) => globalSettingsStore.setStartMinimized(val)"
          >
            <SwitchThumb
              class="bg-button-text my-auto block size-[18px] translate-x-0.5 rounded-full shadow-sm transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px]"
            />
          </SwitchRoot>
        </div>

        <div class="flex w-[48rem] flex-row items-start justify-between">
          <div class="mb-8 flex w-[48rem] flex-row items-start justify-between">
            <div>
              <h3 class="text-lg">
                {{ $t("pages.settings.miscellaneousDeleteAllDataHeading") }}
              </h3>
              <span class="text-dim-2"
                ><span class="text-red-500">{{
                  $t("pages.settings.miscellaneousDeleteAllDataSubtextRed")
                }}</span>
                {{
                  $t("pages.settings.miscellaneousDeleteAllDataSubtext")
                }}</span
              >
            </div>
            <button
              class="text-buttons bg-accent transition-button rounded-md px-4 py-2"
              @click="deleteBoardModalVisible = true"
            >
              Delete
            </button>
          </div>
        </div>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import type { ThemeIdentifiers } from "@/types/kanban-types";

import { kanriThemeSchema } from "@/types/json-schemas";
import emitter from "@/utils/emitter";
import { catppuccin, dark, light } from "@/utils/themes";
import {
  ArrowDownTrayIcon,
  ArrowUpTrayIcon,
  MoonIcon,
  SunIcon,
  SwatchIcon,
} from "@heroicons/vue/24/outline";

import { message, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";

import { useI18n } from "vue-i18n";
import { isReminderLeadTime, normalizeStartPage } from "@/utils/reminders";
import { DEFAULT_QUICK_CAPTURE_SHORTCUT, validateShortcut } from "@/utils/quickCapture";
import { normalizeLocalApiPort } from "@/utils/localApi";

const router = useRouter();

const globalSettingsStore = useSettingsStore();
const theme = useThemeStore();

const { t, locale } = useI18n();

const { activeTheme } = toRefs(theme)
const themeEditorDisplayed = computed(() => activeTheme.value === "custom");
const systemTheme = useDark();

const deleteBoardModalVisible = ref(false);

const setTheme = async (themeName: ThemeIdentifiers) => {
  activeTheme.value = themeName;

  const themes = { catppuccin, dark, light };

  if (themeName === "custom") {
    // handling is done through watcher in CustomThemeEditor
    return;
  }

  if (themeName === "auto") {
    const resolvedThemeName = systemTheme.value ? "dark" : "light";
    await theme.toggleAutoTheme(resolvedThemeName);

    return;
  }

  await theme.setTheme(themeName, themes[themeName]);
};

const themeIconClass = (theme: string) => {
  if (theme === activeTheme.value) return "text-accent";
  else return "";
};

const deleteAllData = async () => {
  if (!deleteBoardModalVisible.value) return;

  await globalSettingsStore.deleteAllData();
  activeTheme.value = "dark";

  router.go(0);

  await message("Successfully deleted data.", { title: "Kanri", kind: "info" });
};

// invalid input (empty, below 1, not a number) falls back to the saved value; decimals are cut off
const onArchiveAfterDaysChanged = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const value = Number(input.value);
  if (input.value.trim() === "" || !Number.isFinite(value) || value < 1) {
    input.value = String(globalSettingsStore.archiveAfterDays);
    return;
  }
  await globalSettingsStore.setArchiveAfterDays(value);
  input.value = String(globalSettingsStore.archiveAfterDays);
};

const onReminderLeadTimeChanged = async (event: Event) => {
  const value = (event.target as HTMLSelectElement).value;
  if (!isReminderLeadTime(value)) return;
  await globalSettingsStore.setReminderLeadTime(value);
};

const onStartPageChanged = async (event: Event) => {
  const value = (event.target as HTMLSelectElement).value;
  await globalSettingsStore.setStartPage(normalizeStartPage(value));
};

/* Tray and quick capture */

const boardsStore = useBoardsStore();

const shortcutDraft = ref(globalSettingsStore.quickCaptureShortcut);
const shortcutValidationError = ref("");

// the settings may finish loading after this page was created (direct start on this page)
watch(
  () => globalSettingsStore.quickCaptureShortcut,
  (value) => {
    shortcutDraft.value = value;
  },
);

const onShortcutChanged = async () => {
  const result = validateShortcut(shortcutDraft.value);
  if (!result.valid) {
    shortcutValidationError.value = t(
      result.reason === "modifier"
        ? "pages.settings.trayShortcutInvalidModifier"
        : result.reason === "key"
          ? "pages.settings.trayShortcutInvalidKey"
          : "pages.settings.trayShortcutInvalidFormat",
    );
    return;
  }
  shortcutValidationError.value = "";
  shortcutDraft.value = result.shortcut;
  if (result.shortcut !== globalSettingsStore.quickCaptureShortcut) {
    // the layout re-registers the shortcut when the setting changes
    await globalSettingsStore.setQuickCaptureShortcut(result.shortcut);
  }
};

const resetShortcut = async () => {
  shortcutDraft.value = DEFAULT_QUICK_CAPTURE_SHORTCUT;
  await onShortcutChanged();
};

/* Local API (spec docs/specs/local-api.md) */

const localApiTokenVisible = ref(false);
const localApiCopied = ref<"" | "token" | "mcp">("");
let localApiCopiedTimer: ReturnType<typeof setTimeout> | null = null;

const onLocalApiPortChanged = (event: Event) => {
  const input = event.target as HTMLInputElement;
  const port = normalizeLocalApiPort(input.value);
  input.value = String(port);
  if (port !== globalSettingsStore.localApiPort) void globalSettingsStore.setLocalApiPort(port);
};

const localApiMcpCommand = (token: string) =>
  `claude mcp add --scope user --transport http kanri http://127.0.0.1:${globalSettingsStore.localApiPort}/mcp --header "Authorization: Bearer ${token}"`;

const copyLocalApiText = async (which: "token" | "mcp", text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    localApiCopied.value = which;
    if (localApiCopiedTimer) clearTimeout(localApiCopiedTimer);
    localApiCopiedTimer = setTimeout(() => (localApiCopied.value = ""), 1500);
  } catch (err) {
    console.warn("Could not copy to the clipboard:", err);
  }
};

const quickCaptureInboxLabel = computed(() => {
  const boardId = globalSettingsStore.quickCaptureBoardId;
  const columnId = globalSettingsStore.quickCaptureColumnId;
  if (!boardId || !columnId) return t("pages.settings.trayInboxNotSet");

  const board = boardsStore.boardById(boardId);
  const column = board?.columns.find((c) => c.id === columnId);
  if (!board || !column) return t("pages.settings.trayInboxInvalid");
  return t("pages.settings.trayInboxValue", { boardName: board.title, columnName: column.title });
});

const chooseMarkdownDocumentsFolder = async () => {
  const selected = await open({
    directory: true,
    multiple: false,
    defaultPath: globalSettingsStore.markdownDocumentsFolder || undefined,
  });
  if (!selected || Array.isArray(selected)) return;

  await globalSettingsStore.setMarkdownDocumentsFolder(selected);
};

const exportThemeToJson = async () => {
  const filePath = await save({
    defaultPath: "./kanri_theme_export.json",
    filters: [
      {
        extensions: ["json"],
        name: "JSON File",
      },
    ],
    title: t("pages.settings.exportThemeDialogTitle"),
  });

  const fileContents = JSON.stringify(theme.colors, null, 2);

  if (filePath == null) return;
  await writeTextFile(filePath, fileContents);
};

const importThemeFromJson = async () => {
  const selected = await open({
    filters: [
      {
        extensions: ["json"],
        name: "JSON File",
      },
    ],
    multiple: false,
  });

  if (selected === null) return;

  const textFile = await readTextFile(selected as string);
  if (!textFile) return;

  let parsedJson = null;
  try {
    parsedJson = JSON.parse(textFile);
  } catch (error) {
    console.error("Could not parse imported JSON;", error);
    await message(t("pages.settings.loadJsonErrorMessage"), {
      title: "Kanri",
      kind: "error",
    });
  }
  if (parsedJson === null) return;

  let zodParsed = null;
  try {
    zodParsed = kanriThemeSchema.parse(parsedJson);
  } catch (error) {
    console.error(error);
    await message(t("pages.settings.parseJsonErrorMessage"), {
      title: "Kanri",
      kind: "error",
    });
  }
  if (zodParsed === null) return;

  await theme.setTheme("custom", zodParsed);

  // Manual refresh
  router.go(0);
};
</script>

<style>
.bg-accent-checked[data-state="checked"] {
  background-color: var(--accent);
}

.bg-text {
  background-color: var(--text);
}
</style>
