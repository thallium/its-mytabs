import { Server, ServerOptions } from "socket.io";
import { ServerType } from "@hono/node-server";
import { devOriginList, isDemoMode, isDev } from "./util.ts";

export function socketIO(httpServer: ServerType) {
    const config: Partial<ServerOptions> = {};

    if (isDev()) {
        config["cors"] = {
            origin: devOriginList,
            methods: ["GET", "POST"],
        };
    }

    const io = new Server(httpServer, config);

    io.on("connection", (socket) => {
        const clientType = socket.handshake.query.clientType;
        if (clientType === "tabPlayer") {
            socket.join("players");
        } else if (clientType === "controller" && !isDemoMode) {
            for (const event of ["play", "pause", "no-audio"]) {
                socket.on(event, () => io.to("players").emit(event));
            }
            socket.on("seek", (position: number) => {
                if (Number.isFinite(position)) {
                    io.to("players").emit("seek", position);
                }
            });
        } else {
            socket.disconnect();
        }
    });

    return io;
}
