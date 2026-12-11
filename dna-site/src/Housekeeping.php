<?php
declare(strict_types=1);

namespace DnaSite;

/**
 * Deletes runtime data the privacy page promises not to keep:
 *  - per-IP rate files (hashed IPs) with no activity for more than an hour
 *  - daily abuse logs older than 30 days
 * Runs from both endpoints (at most once every 10 minutes) and from the hourly cron script dna-site/housekeeping.php,
 * and never fails a request.
 */
final class Housekeeping
{
    private const INTERVAL = 600;
    private const RATE_MAX_AGE = 3600;
    private const LOG_MAX_DAYS = 30;

    public static function run(Config $config, Storage $storage, bool $force = false): void
    {
        try {
            $marker = $storage->path('.housekeeping');
            if (!$force && is_file($marker) && filemtime($marker) >= time() - self::INTERVAL) {
                return;
            }
            if (!is_dir($storage->path(''))) {
                return; // nothing stored yet
            }
            @touch($marker);
            $now = time();
            foreach (glob($storage->path('rates/ip-*.json')) ?: [] as $path) {
                // An old mtime means every bucket in the file has already expired, so nothing active is lost.
                if (preg_match('/\Aip-[a-f0-9]{64}\.json\z/', basename($path)) === 1
                    && filemtime($path) < $now - self::RATE_MAX_AGE) {
                    @unlink($path);
                }
            }
            $oldestDay = gmdate('Y-m-d', $now - self::LOG_MAX_DAYS * 86400);
            if (is_dir($storage->path('logs'))) {
                // Same lock Log::write holds, so a log being written is never deleted under it.
                $storage->locked('logs/.lock', static function () use ($storage, $oldestDay): void {
                    foreach (glob($storage->path('logs/*.jsonl')) ?: [] as $path) {
                        $name = basename($path);
                        if (preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}\.jsonl\z/', $name) === 1 && substr($name, 0, 10) < $oldestDay) {
                            @unlink($path);
                        }
                    }
                });
            }
        } catch (\Throwable $exception) {
            error_log('DNA form handler: housekeeping skipped.');
        }
    }
}
