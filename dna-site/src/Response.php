<?php
declare(strict_types=1);

namespace DnaSite;

final class Response
{
    public static function send(int $status, ?string $error, string $language = 'en'): void
    {
        if (str_contains(strtolower($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json')) {
            self::json($status, $error === null ? ['ok' => true] : ['ok' => false, 'error' => $error]);
            return;
        }
        $page = Messages::page($error, $language);
        self::headers($status, 'text/html; charset=UTF-8');
        echo $page;
    }

    public static function json(int $status, array $value): void
    {
        $body = json_encode($value, JSON_THROW_ON_ERROR);
        self::headers($status, 'application/json; charset=UTF-8');
        echo $body;
    }

    private static function headers(int $status, string $contentType): void
    {
        header_remove('X-Powered-By');
        http_response_code($status);
        header('Content-Type: ' . $contentType);
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: no-store');
    }
}
