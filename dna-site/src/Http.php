<?php
declare(strict_types=1);

namespace DnaSite;

final class Http
{
    public function post(string $url, string $body, array $headers): array
    {
        $curl = curl_init($url);
        if ($curl === false) {
            throw new \RuntimeException('Cannot initialize service request');
        }
        try {
            if (!curl_setopt_array($curl, [
                CURLOPT_POST => true,
                CURLOPT_POSTFIELDS => $body,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_SSL_VERIFYPEER => true,
                CURLOPT_SSL_VERIFYHOST => 2,
                CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
                CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_TIMEOUT => 10,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_MAXREDIRS => 0,
            ])) {
                throw new \RuntimeException('Cannot configure service request');
            }
            $response = curl_exec($curl);
            if ($response === false) {
                throw new \RuntimeException('Service network failure');
            }
            return ['status' => (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE), 'body' => $response];
        } finally {
            unset($curl); // curl_close() is a no-op since PHP 8.0 and deprecated in 8.5
        }
    }
}
