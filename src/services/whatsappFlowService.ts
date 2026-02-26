
import crypto from 'crypto';

export class WhatsAppFlowService {
    /**
     * Decrypts the request body from WhatsApp.
     * Requires the RSA Private Key (PEM format).
     */
    static decryptRequest(body: any, privateKeyPem: string) {
        const { encrypted_aes_key, encrypted_flow_data, initial_vector } = body;

        // 1. Decrypt the AES key created by the client using our Private Key
        const decryptedAesKey = crypto.privateDecrypt(
            {
                key: crypto.createPrivateKey(privateKeyPem),
                padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
                oaepHash: 'sha256',
            },
            Buffer.from(encrypted_aes_key, 'base64')
        );

        // 2. Decrypt the Flow data using the AES key
        const flowDataBuffer = Buffer.from(encrypted_flow_data, 'base64');
        const initialVectorBuffer = Buffer.from(initial_vector, 'base64');

        const TAG_LENGTH = 16;
        const encryptedFlowDataBody = flowDataBuffer.subarray(0, -TAG_LENGTH);
        const encryptedFlowDataTag = flowDataBuffer.subarray(-TAG_LENGTH);

        const decipher = crypto.createDecipheriv(
            'aes-128-gcm',
            decryptedAesKey,
            initialVectorBuffer
        );
        decipher.setAuthTag(encryptedFlowDataTag);

        const decryptedJSONString = Buffer.concat([
            decipher.update(encryptedFlowDataBody),
            decipher.final(),
        ]).toString('utf-8');

        return {
            decryptedBody: JSON.parse(decryptedJSONString),
            aesKeyBuffer: decryptedAesKey,
            initialVectorBuffer,
        };
    }

    /**
     * Encrypts the response to send back to WhatsApp.
     */
    static encryptResponse(response: any, aesKeyBuffer: Buffer, initialVectorBuffer: Buffer) {
        // Flip the initialization vector (Meta requirement)
        const flippedIv = Buffer.from(initialVectorBuffer.map((byte) => ~byte));

        // Encrypt the response data
        const cipher = crypto.createCipheriv(
            'aes-128-gcm',
            aesKeyBuffer,
            flippedIv
        );

        const encryptedBody = Buffer.concat([
            cipher.update(JSON.stringify(response), 'utf-8'),
            cipher.final(),
        ]);

        const tag = cipher.getAuthTag();

        return Buffer.concat([encryptedBody, tag]).toString('base64');
    }

    /**
     * Handles the flow logic and returns the next screen/data.
     */
    static async handleFlowRequest(decryptedBody: any, tenantId: string) {
        const { action, screen, data, version, flow_token } = decryptedBody;

        console.log(`[FlowService] Handling action: ${action}, screen: ${screen}`);

        if (action === 'ping') {
            return {
                data: {
                    status: 'active',
                },
            };
        }

        if (action === 'INIT') {
            // Usually returns the first screen or dynamic data
            return {
                screen: screen || 'FIRST_SCREEN',
                data: {
                    // Populate with dynamic data if needed
                }
            };
        }

        if (action === 'data_exchange') {
            // Handle logical transitions or data validation
            // This is where you'd save data to DB or calculate next screen

            // Example: If screen is 'SIGNUP', handle the signup data
            if (screen === 'SIGNUP') {
                console.log('[FlowService] Received signup data:', data);
                // await prisma.contact.update(...)
                return {
                    screen: 'CONFIRMATION',
                    data: {
                        message: 'Successfully registered!'
                    }
                };
            }

            // Default fallback
            return {
                screen: 'SUCCESS',
                data: {
                    acknowledged: true
                }
            };
        }

        return {
            data: {
                error: 'unsupported_action',
                error_message: `Action ${action} is not supported`
            }
        };
    }
}
