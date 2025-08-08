import express from 'express';
import logger from 'morgan';
import dotenv from 'dotenv';
import { createClient } from '@libsql/client';

import { Server } from 'socket.io';
import { createServer } from 'http';

dotenv.config();
const port = process.env.PORT ?? 3000;

const app = express();
const server = createServer(app);
const io = new Server(server, {
    connectionStateRecovery: { maxAttempts: 10 },
});

const db = createClient({
    url: process.env.DB_URL,
    authToken: process.env.DB_TOKEN,
});

await db.execute(
    `CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message TEXT NOT NULL,
        username TEXT NOT NULL,
        created_at TEXT NOT NULL
    )`
)

io.on('connection', async (socket) => {
    let username = socket.handshake.auth.username ?? 'anonymous';

    io.emit('user notification', `${username} joined the chat`);

    socket.on('disconnect', () => {
        io.emit('user notification', `${username} left the chat`);
    });

    socket.on('message sent', async (msg) => {
        let result;
        let created_at = new Date().toISOString();

        try {
            result = await db.execute(
                {
                    sql: `INSERT INTO messages (message, username, created_at) VALUES (:message, :username, :created_at)`,
                    args: [msg, username, created_at]
                }
            )
        } catch (e) {
            console.error(e);
            return
        }

        io.emit('message sent', result.lastInsertRowid.toString(), msg, username, created_at);
    });

    if (!socket.recovered) {
        try {
            const results = await db.execute(
                {
                    sql: `SELECT * FROM messages WHERE id > ?`,
                    args: [socket.handshake.auth.serverOffset ?? 0]
                }
            );

            results.rows.forEach((row) => {
                io.emit('message sent', row.id.toString(), row.message, row.username, row.created_at);
            });
        } catch (e) {
            console.error(e);
            return
        }
    }
});

app.use(logger('dev'));

app.use(express.static(process.cwd() + '/client'));

app.get('/', (req, res) => {
    res.sendFile(process.cwd() + '/client/index.html');
});

server.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
});