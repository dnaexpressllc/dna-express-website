<?php
declare(strict_types=1);

namespace DnaSite;

final class Log
{
    public function __construct(private Config $config, private Storage $storage)
    {
    }

    public function write(string $ip, string $result, string $reason): void
    {
        if (!in_array($result, ['sent', 'drop', 'invalid', 'rate', 'failed', 'too_large'], true)
            || preg_match('/\A[a-z_]{1,32}\z/', $reason) !== 1) {
            throw new \RuntimeException('Invalid log code');
        }
        $this->storage->locked('logs/.lock', function () use ($ip, $result, $reason): void {
            $now = time();
            $oldestDay = gmdate('Y-m-d', $now - 30 * 86400);
            foreach (glob($this->storage->path('logs/*.jsonl')) ?: [] as $path) {
                $name = basename($path);
                if (preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}\.jsonl\z/', $name) === 1
                    && substr($name, 0, 10) < $oldestDay) {
                    $this->storage->locked('logs/' . $name, static function () use ($path): void {
                        if (!unlink($path)) {
                            throw new \RuntimeException('Cannot prune log');
                        }
                    });
                }
            }
            $line = json_encode([
                't' => gmdate('Y-m-d\TH:i:s\Z', $now),
                'ip' => substr(hash_hmac('sha256', $ip, $this->config->string('ip_salt')), 0, 16),
                'result' => $result,
                'reason' => $reason,
            ], JSON_THROW_ON_ERROR) . "\n";
            $this->storage->locked('logs/' . gmdate('Y-m-d', $now) . '.jsonl', static function ($file) use ($line): void {
                if (fseek($file, 0, SEEK_END) !== 0) {
                    throw new \RuntimeException('Cannot seek log');
                }
                Storage::append($file, $line);
            });
        });
    }
}
