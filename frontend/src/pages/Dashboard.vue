<script>
import { defineComponent } from "vue";
import Logo from "../components/Logo.vue";

export default defineComponent({
    components: {
        Logo,
    },
    data() {
        return {
            demo: window.isDemo,
            fixedNavbar: false,
        };
    },
    watch: {
        $route() {
            this.fixedNavbar = false;
        },
    },
    methods: {
        onSetFixedHeader(val) {
            this.fixedNavbar = val;
        },
    },
});
</script>

<template>
    <div
        :class='{
            "fixed-navbar": fixedNavbar,
        }'
    >
        <div class="my-navbar" :class="{ compact: $route.name === 'tab' }">
            <Logo />

            <div class="toolbar">
                <div class="left">
                    <router-link to="/" v-if="!demo">
                        <font-awesome-icon :icon='["fas", "folder"]' />
                        Tabs
                    </router-link>

                    <router-link to="/new-tab" v-if="!demo">
                        <font-awesome-icon :icon='["fas", "plus"]' />
                        New Tab
                    </router-link>

                    <router-link to="/settings">
                        <font-awesome-icon :icon='["fas", "gear"]' />
                        Settings
                    </router-link>
                </div>
            </div>
        </div>

        <router-view v-slot="{ Component }">
            <component :is="Component" @setFixedHeader="onSetFixedHeader" />
        </router-view>
    </div>
</template>

<style lang="scss" scoped>
@import "../styles/vars.scss";

$navHeight: 100px;

.fixed-navbar {
    .my-navbar {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        z-index: 1000;
        width: 100vw;
        margin-bottom: 0;
        background-color: #212529;
    }
}

.my-navbar {
    height: $navHeight;
    border-bottom: 1px solid #3c3b40;
    display: flex;
    justify-content: center;
    align-items: center;
    margin-bottom: 20px;

    [data-bs-theme="light"] & {
        border-bottom-color: #dadada;
    }

    .toolbar {
        padding: 0 30px 0 40px;
        flex: 1;
        display: flex;
        justify-content: space-between;

        & > div {
            flex-grow: 4;
            display: flex;
            column-gap: 50px;

            &.left {
                justify-content: flex-start;
            }

            &.right {
                justify-content: flex-end;
            }

            & > a {
                display: flex;
                align-items: center;
                justify-content: center;

                // item from top to bottom
                flex-direction: column;
            }
        }

        svg {
            font-size: 20px;
        }
    }
}

.fixed-navbar {
    padding-top: $navHeight + 20px;
}

.mobile {
    $navHeightMobile: 75px;

    .my-navbar {
        height: $navHeightMobile;

        .navbar-brand {
            width: $navHeightMobile;
            height: $navHeightMobile;
            font-size: 15px;
        }

        .toolbar {
            padding: 0 0 0 10px;

            & > div {
                column-gap: 10px;
            }
        }
    }

    .fixed-navbar {
        padding-top: $navHeightMobile + 20px;
    }
}

.my-navbar.compact {
    position: fixed;
    inset: 0 0 auto;
    height: 56px;
    margin: 0;
    padding: 0 20px;
    background: white;
    border-bottom: 1px solid #dfe3ea;
    font-size: 13px;
    .navbar-brand {
        width: 40px;
        height: 40px;
    }
    .toolbar {
        padding: 0 0 0 24px;
        gap: 14px;
        > div {
            gap: 20px;
        }
        > div > a {
            color: #30394a;
            flex-direction: row;
            gap: 6px;
        }
        svg {
            font-size: 13px;
        }
    }
    @media (max-width: 560px) {
        padding: 0 8px;
        .toolbar {
            padding-left: 10px;
            > div {
                gap: 12px;
            }
            svg {
                display: none;
            }
        }
    }
}
</style>
