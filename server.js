const express = require("express");
const cors = require("cors");
const multer = require("multer");
const fetch = require("node-fetch");
const FormData = require("form-data");

const app = express();
const upload = multer({ limits: { fileSize: 25 * 1024 * 1024 } }); // 25MB

app.use(cors());
app.use(express.json());

/* -------------------------------
   Helpers
--------------------------------*/

function timestamp() {
    return (Date.now() / 1000).toFixed(3);
}

function uuid() {
    return require("crypto").randomUUID();
}

function randomToken(length = 43) {
    const chars =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

    let out = "";

    for (let i = 0; i < length; i++) {
        out += chars[Math.floor(Math.random() * chars.length)];
    }

    return out;
}

/*
Generate defaults if frontend does not send them
*/
function normalizeIds(body) {
    return {
        image_key: body.image_key || uuid(),
        anonymous_user_id: body.anonymous_user_id || uuid(),
        client_id: body.client_id || randomToken(43)
    };
}

/* -------------------------------
   Health Check
--------------------------------*/

app.get("/", (req, res) => {
    res.json({
        ok: true,
        message: "MagicStudio proxy server running"
    });
});

/* -------------------------------
   Main Endpoint
--------------------------------*/

app.post(
    "/erase",
    upload.fields([
        { name: "image_file", maxCount: 1 },
        { name: "mask_file", maxCount: 1 }
    ]),
    async (req, res) => {
        try {
            if (
                !req.files ||
                !req.files.image_file ||
                !req.files.mask_file
            ) {
                return res.status(400).json({
                    error: "image_file and mask_file are required"
                });
            }

            const ids = normalizeIds(req.body);

            const imageFile = req.files.image_file[0];
            const maskFile = req.files.mask_file[0];

            /* ---------------------------------
               STEP 1: Upload Original Image
            --------------------------------- */

            const fd1 = new FormData();

            fd1.append("image_key", ids.image_key);
            fd1.append(
                "image_file",
                imageFile.buffer,
                imageFile.originalname || "image.png"
            );

            fd1.append("user_profile_id", "null");
            fd1.append("anonymous_user_id", ids.anonymous_user_id);
            fd1.append("request_timestamp", timestamp());
            fd1.append("user_is_subscribed", "false");
            fd1.append("client_id", ids.client_id);

            const uploadRes = await fetch(
                "https://ai-api.magicstudio.com/api/magic-erase/upload",
                {
                    method: "POST",
                    body: fd1,
                    headers: fd1.getHeaders()
                }
            );

            const uploadText = await uploadRes.text();

            let uploadJson;
            try {
                uploadJson = JSON.parse(uploadText);
            } catch {
                uploadJson = { raw: uploadText };
            }

            if (!uploadRes.ok) {
                return res.status(uploadRes.status).json({
                    step: "upload",
                    error: "Upload request failed",
                    response: uploadJson
                });
            }

            /* ---------------------------------
               STEP 2: Magic Erase
            --------------------------------- */

            const fd2 = new FormData();

            fd2.append("image_key", ids.image_key);
            fd2.append(
                "mask_file",
                maskFile.buffer,
                "mask.png"
            );

            fd2.append("output_image_quality", "100");
            fd2.append("output_format", "data_url");
            fd2.append("auto_delete_data", "true");

            fd2.append("user_profile_id", "null");
            fd2.append("anonymous_user_id", ids.anonymous_user_id);
            fd2.append("request_timestamp", timestamp());
            fd2.append("user_is_subscribed", "false");
            fd2.append("client_id", ids.client_id);

            const eraseRes = await fetch(
                "https://ai-api.magicstudio.com/api/magic-erase",
                {
                    method: "POST",
                    body: fd2,
                    headers: fd2.getHeaders()
                }
            );

            const eraseText = await eraseRes.text();

            let eraseJson;
            try {
                eraseJson = JSON.parse(eraseText);
            } catch {
                eraseJson = { raw: eraseText };
            }

            if (!eraseRes.ok) {
                return res.status(eraseRes.status).json({
                    step: "erase",
                    error: "Erase request failed",
                    response: eraseJson
                });
            }

            /* ---------------------------------
               Success Response
            --------------------------------- */

            return res.json({
                ok: true,
                ids,
                upload_response: uploadJson,
                ...eraseJson
            });

        } catch (err) {
            console.error(err);

            return res.status(500).json({
                error: String(err)
            });
        }
    }
);

/* -------------------------------
   Start Server
--------------------------------*/

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        `MagicStudio proxy server running on http://localhost:${PORT}`
    );
});