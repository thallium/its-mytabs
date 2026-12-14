<script setup lang="ts">
import { useRoute } from "vue-router";
import { Notifications } from "@kyvg/vue3-notification";
import { computed, ref } from "vue";
import { colorTheme } from "../app.ts";

const route = useRoute();

// @ts-ignore
const version = ref(appVersion);
const hideFooter = computed(() => route.meta?.hideFooter);
</script>

<template>
    <div :class='{ workspace: !hideFooter, light: colorTheme === "light" }' :data-bs-theme="hideFooter ? undefined : colorTheme">
        <!-- Add :key to disable vue router re-use the same component -->
        <router-view :key="route.fullPath" />

        <footer v-if="!hideFooter" class="py-4">
            It's MyTabs
            <span class="version me-3">{{ version }}</span>
            <a href="https://github.com/louislam/its-mytabs" target="_blank">GitHub</a>
        </footer>

        <notifications position="bottom right" />
    </div>
</template>

<style lang="scss">
@use "../styles/workspace";
</style>
