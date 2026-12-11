<?php
declare(strict_types=1);

namespace DnaSite;

final class RateLimiter
{
    public function __construct(private Config $config, private Storage $storage)
    {
    }

    public function countIp(string $ip): bool
    {
        $hash = hash_hmac('sha256', $ip, $this->config->string('ip_salt'));
        return $this->storage->locked('rates/ip-' . $hash . '.json', function ($file): bool {
            $now = time();
            $buckets = Storage::readJson($file);
            foreach ($buckets as $second => $count) {
                if (!is_int($second) || !is_int($count) || $count < 1) {
                    error_log('DNA form handler: invalid rate counter reset.');
                    $buckets = [];
                    break;
                }
                if ($second <= $now - 3600) {
                    unset($buckets[$second]);
                }
            }
            $buckets[$now] = ($buckets[$now] ?? 0) + 1;
            Storage::write($file, json_encode($buckets, JSON_THROW_ON_ERROR));
            return array_sum($buckets) <= $this->config->limit('per_ip_hour');
        });
    }

    /** Hold the daily lock through send so parallel workers cannot exceed the cap. */
    public function sendWithinDailyLimit(callable $send): string
    {
        return $this->storage->locked('rates/site_day.json', function ($file) use ($send): string {
            $state = Storage::readJson($file);
            if ($state !== [] && (!is_string($state['day'] ?? null)
                || !is_int($state['count'] ?? null) || $state['count'] < 0)) {
                error_log('DNA form handler: invalid daily counter reset.');
                $state = [];
            }
            $day = gmdate('Y-m-d');
            $count = ($state['day'] ?? null) === $day ? $state['count'] : 0;
            if ($count >= $this->config->limit('site_day')) {
                return 'rate';
            }
            if (!$send()) {
                return 'failed';
            }
            // A network call may have crossed midnight in UTC.
            $sentDay = gmdate('Y-m-d');
            try {
                Storage::write($file, json_encode([
                    'day' => $sentDay,
                    'count' => ($sentDay === $day ? $count : 0) + 1,
                ], JSON_THROW_ON_ERROR));
            } catch (\Throwable $exception) {
                // Graph already accepted the mail: report success so the visitor does not send a duplicate.
                error_log('DNA form handler: daily counter not updated after a sent message.');
            }
            return 'sent';
        });
    }
}
