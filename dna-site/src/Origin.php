<?php
declare(strict_types=1);

namespace DnaSite;

final class Origin
{
    public static function allowed(array $server, array $allowed): bool
    {
        if (array_key_exists('HTTP_ORIGIN', $server)) {
            return is_string($server['HTTP_ORIGIN']) && in_array($server['HTTP_ORIGIN'], $allowed, true);
        }
        $referer = $server['HTTP_REFERER'] ?? null;
        if (!is_string($referer) || preg_match('/[\x00-\x20\x7F]/', $referer) !== 0) {
            return false;
        }
        $parts = parse_url($referer);
        if ($parts === false || !isset($parts['scheme'], $parts['host'])) {
            return false;
        }
        $origin = $parts['scheme'] . '://' . $parts['host'];
        if (isset($parts['port'])) {
            $origin .= ':' . $parts['port'];
        }
        return in_array($origin, $allowed, true);
    }
}
