<script>
import { defineComponent } from "vue";
import { notify } from "@kyvg/vue3-notification";
import { baseURL } from "../app.js";

export default defineComponent({
    props: {
        tab: {
            type: Object,
            required: true,
        },
        showArtist: {
            type: Boolean,
            default: true,
        },
    },

    emits: ["delete", "favToggled"],

    methods: {
        handleEdit() {
            this.$router.push(`/tab/${this.tab.id}/edit/info`);
        },

        handleDelete() {
            this.$emit("delete", this.tab.id, this.tab.title, this.tab.artist);
        },

        async toggleFav() {
            const newFavStatus = !this.tab.fav;

            try {
                const res = await fetch(baseURL + `/api/tab/${this.tab.id}/fav`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        fav: newFavStatus,
                    }),
                });

                if (res.status === 200) {
                    this.tab.fav = newFavStatus;
                    this.$emit("favToggled");
                } else {
                    const data = await res.json();
                    throw new Error(data.message || "Failed to update favorite status");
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
    <div class="tab-item">
        <button
            class="fav-btn"
            aria-label="Favorite"
            :aria-pressed="tab.fav"
            @click="toggleFav"
            :class='{ "fav-active": tab.fav }'
        >
            <font-awesome-icon
                :icon='tab.fav ? "star" : ["far", "star"]'
            />
        </button>

        <router-link class="info" :to="`/tab/${tab.id}`">
            <div class="title">{{ tab.title }}</div>
            <div class="artist" v-if="showArtist">{{ tab.artist }}</div>
        </router-link>

        <div class="btn-group action-buttons" role="group" aria-label="Tab actions">
            <button class="btn btn-sm btn-secondary" @click="handleEdit" aria-label="Edit">
                <font-awesome-icon icon="pen" />
            </button>
            <button class="btn btn-sm btn-danger" @click="handleDelete" aria-label="Delete">
                <font-awesome-icon icon="trash" />
            </button>
        </div>
    </div>
</template>

<style scoped lang="scss">
.tab-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px;
    border-radius: 7px;
    &:hover,
    &:focus-within {
        background: var(--panel);
    }
    .fav-btn {
        background: none;
        border: none;
        color: var(--muted);
        padding: 4px 0;
        &:hover,
        &.fav-active {
            color: #e59b19;
        }
    }
    .info {
        flex: 1;
        min-width: 0;
        color: var(--ink);
        font-weight: 550;
        &:hover {
            color: var(--blue);
        }
    }
    .artist {
        font-size: 12px;
        font-weight: 400;
        color: var(--muted);
    }
    .action-buttons .btn {
        border-radius: 7px;
        width: 30px;
        padding: 5px;
        background: transparent;
        color: var(--muted);
        border-color: transparent;
        &:hover,
        &:focus-visible {
            background: var(--paper);
            color: var(--blue);
            border-color: currentColor;
        }
        &.btn-danger:hover {
            color: var(--danger);
        }
    }
}
</style>
