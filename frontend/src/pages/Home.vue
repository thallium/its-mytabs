<script>
import { defineComponent } from "vue";
import { notify } from "@kyvg/vue3-notification";
import { baseURL, getSetting } from "../app.js";
import TabItem from "../components/TabItem.vue";

export default defineComponent({
    components: {
        TabItem,
    },

    data() {
        return {
            tabList: [],
            ready: false,
            searchQuery: "",
            setting: {},
            recentLimit: 20,
        };
    },

    async mounted() {
        this.setting = getSetting();

        try {
            const res = await fetch(baseURL + "/api/tabs");
            const data = await res.json();
            this.tabList = Array.isArray(data.tabs) ? data.tabs : [];
            this.ready = true;

            await this.$nextTick();
            this.$refs.searchInput?.focus();
        } catch (error) {
            notify({
                text: error.message,
                type: "error",
            });
        }
    },

    computed: {
        filteredTabList() {
            if (!this.searchQuery.trim()) return this.tabList;

            const query = this.searchQuery.trim().toLowerCase();

            return this.tabList.filter((tab) => {
                const title = (tab.title || "").toLowerCase();
                const artist = (tab.artist || "").toLowerCase();
                return title.includes(query) || artist.includes(query);
            });
        },

        favoritedTabs() {
            return this.tabList.filter((tab) => tab.fav);
        },

        // Tabs the user opened most recently (tracked via lastAccessAt in KV).
        recentTabs() {
            const opened = this.tabList
                .filter((tab) => tab.lastAccessAt)
                .sort((a, b) => new Date(b.lastAccessAt).getTime() - new Date(a.lastAccessAt).getTime());
            return opened.slice(0, this.recentLimit);
        },

        groupedTabs() {
            const groups = {};

            for (const tab of this.filteredTabList) {
                const rawArtist = tab.artist || "Unknown Artist";

                // Normalize for grouping (ignore case + trim)
                const key = rawArtist.trim().toLowerCase();

                if (!groups[key]) {
                    groups[key] = {
                        displayName: rawArtist.trim() || "Unknown Artist",
                        tabs: [],
                    };
                }

                groups[key].tabs.push(tab);
            }

            // Sort artists alphabetically
            const sortedArtists = Object.values(groups).sort((a, b) => a.displayName.localeCompare(b.displayName));

            // Sort songs alphabetically inside each artist
            sortedArtists.forEach((group) => {
                group.tabs.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
            });

            return sortedArtists;
        },
    },

    methods: {
        handleFavToggled() {
            // Force re-render by creating a new array reference
            this.tabList = [...this.tabList];
        },

        async deleteTab(id, title, artist) {
            if (!confirm(`Are you sure you want to delete ${artist} - ${title}?`)) return;

            try {
                const res = await fetch(baseURL + `/api/tab/${id}`, {
                    method: "DELETE",
                });

                if (res.status === 200) {
                    this.tabList = this.tabList.filter((tab) => tab.id !== id);

                    notify({
                        text: "Tab deleted successfully",
                        type: "success",
                    });
                } else {
                    const data = await res.json();
                    throw new Error(data.message || "Failed to delete tab");
                }
            } catch (error) {
                notify({
                    text: error.message,
                    type: "error",
                });
            }
        },
    },
});
</script>

<template>
    <div class="container-fluid home-container">
        <div class="library-grid" v-if="ready">
            <!-- Column 1: Tab List with search -->
            <div class="home-col-tablist">
                <h4 class="section-heading">All Tabs</h4>
                <div class="search-section mb-3">
                    <div class="input-group">
                        <span class="input-group-text">
                            <font-awesome-icon icon="magnifying-glass" />
                        </span>

                        <input
                            type="text"
                            class="form-control search-input"
                            v-model="searchQuery"
                            placeholder="Search by title or artist..."
                            ref="searchInput"
                            aria-label="Search tabs"
                        />

                        <button
                            class="input-group-text bg-transparent border-0 cursor-pointer"
                            type="button"
                            @click='searchQuery = ""'
                            v-if="searchQuery"
                            aria-label="Clear search"
                        >
                            ✕
                        </button>
                    </div>
                </div>

                <div class="mb-2 ms-2">
                    Total Tabs: {{ tabList.length }}
                    <span v-if="searchQuery" class="text-muted">
                        ({{ filteredTabList.length }} shown)
                    </span>
                </div>

                <template v-if="this.setting.groupByArtist && groupedTabs">
                    <div v-for="group in groupedTabs" :key="group.displayName" class="mb-4">
                        <h5 class="ms-2">{{ group.displayName }}</h5>

                        <TabItem
                            v-for="tab in group.tabs"
                            :key="tab.id"
                            :tab="tab"
                            :show-artist="false"
                            @delete="deleteTab"
                            @favToggled="handleFavToggled"
                        />
                    </div>
                </template>

                <template v-else>
                    <TabItem
                        v-for="tab in filteredTabList"
                        :key="tab.id"
                        :tab="tab"
                        :show-artist="true"
                        @delete="deleteTab"
                        @favToggled="handleFavToggled"
                    />
                </template>

                <div
                    v-if="filteredTabList.length === 0 && searchQuery"
                    class="empty-state text-center py-5 mb-4 fs-5"
                >
                    <p class="text-muted">No tabs found for "{{ searchQuery }}"</p>

                    <button class="btn btn-sm btn-outline-secondary" @click='searchQuery = ""'>
                        Clear search
                    </button>
                </div>
            </div>

            <!-- Column 2: Recent Tabs -->
            <div class="box box-left">
                <div class="section-heading">
                    <h4>Recent Tabs</h4>
                </div>

                <div v-if="recentTabs.length === 0" class="empty-msg">
                    No Recent Tabs
                </div>

                <TabItem
                    v-for="tab in recentTabs"
                    :key="`recent-${tab.id}`"
                    :tab="tab"
                    :show-artist="true"
                    @delete="deleteTab"
                    @favToggled="handleFavToggled"
                />
            </div>

            <!-- Column 3: Fav Tabs -->
            <div class="box box-right">
                <div class="section-heading">
                    <h4>Favorite Tabs</h4>
                </div>

                <div v-if="favoritedTabs.length === 0" class="empty-msg">
                    No Favorite Tabs
                </div>

                <TabItem
                    v-for="tab in favoritedTabs"
                    :key="`fav-${tab.id}`"
                    :tab="tab"
                    :show-artist="true"
                    @delete="deleteTab"
                    @favToggled="handleFavToggled"
                />
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.library-grid {
    display: grid;
    gap: 14px;
    > div {
        min-width: 0;
        padding: 14px;
        background: var(--paper);
        border: 1px solid var(--edge);
        border-radius: 12px;
        overflow-wrap: anywhere;
    }
    @media (min-width: 992px) {
        grid-template-columns: repeat(3, minmax(0, 1fr));
        > div {
            height: calc(100dvh - 100px);
            overflow-y: auto;
        }
    }
}
.home-container {
    padding: 0;
}
.section-heading {
    margin: 4px 8px 16px;
}
.empty-msg {
    text-align: center;
    padding: 26px 0;
    border-top: 1px solid var(--edge);
}
</style>
