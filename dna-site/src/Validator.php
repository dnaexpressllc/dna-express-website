<?php
declare(strict_types=1);

namespace DnaSite;

final class Validator
{
    private const FULL_FIELDS = ['service', 'ready', 'often', 'team', 'appt', 'notes'];

    public static function language(array $fields): string
    {
        return ($fields['lang'] ?? null) === 'es' ? 'es' : 'en';
    }

    public static function validate(array $fields): ?array
    {
        foreach ($fields as $value) {
            if (!is_string($value) || !mb_check_encoding($value, 'UTF-8')
                || preg_match('/[\x00-\x1F\x7F]/u', $value) !== 0) {
                return null;
            }
        }
        $clean = [];
        foreach (array_merge(['form', 'lang', 'company', 'name', 'email', 'phone', 'pickup', 'delivery', 'cf-turnstile-response'], self::FULL_FIELDS) as $key) {
            $clean[$key] = $fields[$key] ?? '';
        }
        if (!in_array($clean['form'], ['short', 'full'], true) || !in_array($clean['lang'], ['en', 'es'], true)) {
            return null;
        }
        foreach (['company', 'name', 'email', 'phone', 'pickup', 'delivery', 'notes'] as $key) {
            $clean[$key] = trim($clean[$key]);
        }
        foreach (['company', 'name'] as $key) {
            if (!self::requiredText($clean[$key], 100)) {
                return null;
            }
        }
        foreach (['pickup', 'delivery'] as $key) {
            if (!self::requiredText($clean[$key], 80)) {
                return null;
            }
        }
        if (mb_strlen($clean['email'], 'UTF-8') > 254 || filter_var($clean['email'], FILTER_VALIDATE_EMAIL) === false
            || preg_match('/\A[0-9+\-(). ]{0,25}\z/', $clean['phone']) !== 1) {
            return null;
        }
        if ($clean['form'] === 'short') {
            foreach (self::FULL_FIELDS as $key) {
                if ($clean[$key] !== '') {
                    return null;
                }
            }
            return $clean;
        }
        foreach ([
            'service' => ['truckload', 'consolidation'],
            'often' => ['one-time', 'weekly', 'ongoing', 'rfp'],
            'team' => ['yes', 'no'],
            'appt' => ['yes', 'no'],
        ] as $key => $options) {
            if (!in_array($clean[$key], $options, true)) {
                return null;
            }
        }
        if (mb_strlen($clean['notes'], 'UTF-8') > 500 || !self::readyDate($clean['ready'])) {
            return null;
        }
        return $clean;
    }

    private static function requiredText(string $value, int $maximum): bool
    {
        return trim($value) !== '' && mb_strlen($value, 'UTF-8') <= $maximum;
    }

    private static function readyDate(string $value): bool
    {
        if ($value === '') {
            return true;
        }
        if (preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}\z/', $value) !== 1) {
            return false;
        }
        $zone = new \DateTimeZone('America/Denver');
        $date = \DateTimeImmutable::createFromFormat('!Y-m-d', $value, $zone);
        $today = new \DateTimeImmutable('today', $zone);
        return $date !== false && $date->format('Y-m-d') === $value
            && $date >= $today->modify('-1 day') && $date <= $today->modify('+1 year');
    }
}
