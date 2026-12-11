<?php
declare(strict_types=1);

namespace DnaSite;

final class FormToken
{
    public function __construct(private Config $config, private Storage $storage)
    {
    }

    public function mint(): string
    {
        $payload = time() . '.' . bin2hex(random_bytes(16));
        return self::encode($payload) . '.' . self::encode(hash_hmac('sha256', $payload, $this->config->string('hmac_key'), true));
    }

    public function verify(mixed $token): ?array
    {
        if (!is_string($token) || strlen($token) > 128) {
            return null;
        }
        $parts = explode('.', $token);
        if (count($parts) !== 2) {
            return null;
        }
        $payload = self::decode($parts[0]);
        $signature = self::decode($parts[1]);
        if ($payload === null || $signature === null || strlen($signature) !== 32
            || !hash_equals(hash_hmac('sha256', $payload, $this->config->string('hmac_key'), true), $signature)
            || preg_match('/\A([0-9]{1,12})\.([a-f0-9]{32})\z/', $payload, $matches) !== 1) {
            return null;
        }
        $issued = (int) $matches[1];
        $now = time();
        if ($issued <= 0 || $issued > $now + 60 || $now - $issued > $this->config->limit('token_ttl')) {
            return null;
        }
        return ['issued' => $issued, 'nonce' => $matches[2]];
    }

    public function consume(string $nonce, int $issued): bool
    {
        return $this->storage->locked('tokens/.lock', function () use ($nonce, $issued): bool {
            // The token may have expired while this request waited for the lock.
            if (time() - $issued > $this->config->limit('token_ttl')) {
                return false;
            }
            $cutoff = time() - $this->config->limit('token_ttl');
            // Sweep expired nonces at most every 10 minutes, not on every request.
            $marker = $this->storage->path('tokens/.pruned');
            $sweep = !is_file($marker) || filemtime($marker) < time() - 600;
            if ($sweep && !touch($marker)) {
                throw new \RuntimeException('Cannot mark token sweep');
            }
            foreach ($sweep ? (glob($this->storage->path('tokens/*.used')) ?: []) : [] as $path) {
                if (filemtime($path) < $cutoff) {
                    $this->storage->locked('tokens/' . basename($path), static function () use ($path): void {
                        if (!unlink($path)) {
                            throw new \RuntimeException('Cannot prune token');
                        }
                    });
                }
            }
            $relative = 'tokens/' . $nonce . '.used';
            if (is_file($this->storage->path($relative))) {
                return false;
            }
            // Under tokens/.lock the marker's existence is the commit: write it in one call, remove it on failure.
            $path = $this->storage->path($relative);
            // "@": the bootstrap turns warnings into exceptions, which would skip the cleanup below.
            if (@file_put_contents($path, (string) time()) === false) {
                @unlink($path);
                throw new \RuntimeException('Cannot record token use');
            }
            @chmod($path, 0600);
            return true;
        });
    }

    private static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function decode(string $encoded): ?string
    {
        if ($encoded === '' || preg_match('/\A[A-Za-z0-9_-]+\z/', $encoded) !== 1) {
            return null;
        }
        $bytes = base64_decode(strtr($encoded, '-_', '+/'), true);
        return $bytes !== false && hash_equals(self::encode($bytes), $encoded) ? $bytes : null;
    }
}
