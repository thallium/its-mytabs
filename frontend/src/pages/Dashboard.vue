<script setup>
import { Plus, Settings } from "@lucide/vue";
import Logo from "../components/Logo.vue";

const demo = window.isDemo;
</script>

<template>
    <div>
        <nav v-if='$route.name !== "tab"' class="my-navbar" aria-label="Main">
            <Logo aria-label="Tabs" title="Tabs" />
            <strong>It's MyTabs</strong>
            <router-link to="/settings"><Settings /> Settings</router-link>
            <router-link to="/new-tab" v-if="!demo"><Plus /> New Tab</router-link>
        </nav>
        <router-view />
    </div>
</template>
