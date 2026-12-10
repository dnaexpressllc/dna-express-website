<?php
declare(strict_types=1);

namespace DnaSite;

final class Config
{
    private static ?self $instance = null;

    private function __construct(private array $values)
    {
        foreach (['hmac_key', 'ip_salt'] as $key) {
            $value = $this->string($key);
            if (strlen($value) < 64 || strlen($value) % 2 !== 0 || !ctype_xdigit($value)) {
                throw new \RuntimeException('Invalid signing configuration');
            }
        }
        foreach (['turnstile_sitekey', 'turnstile_secret', 'data_dir'] as $key) {
            $this->string($key);
        }
        self::checkUrl($this->string('turnstile_verify_url'));
        $origins = $values['allowed_origins'];
        if (!is_array($origins) || !array_is_list($origins) || $origins === []) {
            throw new \RuntimeException('Invalid origin configuration');
        }
        foreach ($origins as $origin) {
            self::checkUrl($origin);
            $parts = parse_url($origin);
            if (isset($parts['path']) || isset($parts['query']) || isset($parts['fragment'])) {
                throw new \RuntimeException('Invalid origin configuration');
            }
        }
        if (!is_array($values['mail']) || $this->mail('transport') !== 'graph') {
            throw new \RuntimeException('Invalid mail configuration');
        }
        foreach (['tenant_id', 'client_id', 'client_secret', 'sender'] as $key) {
            $this->mail($key);
        }
        if (filter_var($this->mail('sender'), FILTER_VALIDATE_EMAIL) === false) {
            throw new \RuntimeException('Invalid sender configuration');
        }
        foreach (['login_base', 'graph_base'] as $key) {
            self::checkUrl($this->mail($key));
            // Paths are appended to these bases, so a query string or fragment would swallow the endpoint path.
            $parts = parse_url($this->mail($key));
            if (isset($parts['query']) || isset($parts['fragment'])) {
                throw new \RuntimeException('Invalid service base URL');
            }
        }
        if (!is_array($values['limits'])) {
            throw new \RuntimeException('Invalid limit configuration');
        }
        foreach (['per_ip_hour', 'site_day', 'min_seconds', 'token_ttl'] as $key) {
            $limit = $values['limits'][$key] ?? null;
            if (!is_int($limit) || $limit < ($key === 'token_ttl' ? 1 : 0)) {
                throw new \RuntimeException('Invalid limit configuration');
            }
        }
        // A token must be able to pass the "too fast" check before it expires, or every visitor is silently dropped.
        // min_seconds is a bot-check pause, never more than a minute: longer values would outlast Turnstile's
        // 300-second response life and the page's token refresh.
        if ($values['limits']['min_seconds'] > 60 || $values['limits']['min_seconds'] >= $values['limits']['token_ttl']) {
            throw new \RuntimeException('Invalid limit configuration');
        }
    }

    public static function load(string $path): void
    {
        if (!is_file($path) || !is_readable($path)) {
            throw new \RuntimeException('Missing configuration');
        }
        // Configuration is executable PHP, but none of its output is a response.
        ob_start();
        try {
            $values = require $path;
        } finally {
            ob_end_clean();
        }
        if (!is_array($values)) {
            throw new \RuntimeException('Invalid configuration');
        }
        $values += [
            'turnstile_verify_url' => 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
            'allowed_origins' => ['https://dnaexpressllc.com', 'https://www.dnaexpressllc.com'],
            'data_dir' => dirname(__DIR__) . '/var',
            'mail' => [],
            'limits' => [],
        ];
        if (!is_array($values['mail']) || !is_array($values['limits'])) {
            throw new \RuntimeException('Invalid configuration');
        }
        $values['mail'] += [
            'login_base' => 'https://login.microsoftonline.com',
            'graph_base' => 'https://graph.microsoft.com',
        ];
        $values['limits'] += ['per_ip_hour' => 5, 'site_day' => 50, 'min_seconds' => 3, 'token_ttl' => 7200];
        self::$instance = new self($values);
    }

    public static function get(): self
    {
        return self::$instance ?? throw new \RuntimeException('Configuration unavailable');
    }

    public function string(string $key): string
    {
        return self::checkedString($this->values[$key] ?? null);
    }

    public function mail(string $key): string
    {
        return self::checkedString($this->values['mail'][$key] ?? null);
    }

    public function limit(string $key): int
    {
        return $this->values['limits'][$key];
    }

    public function origins(): array
    {
        return $this->values['allowed_origins'];
    }

    private static function checkedString(mixed $value): string
    {
        if (!is_string($value) || $value === '' || preg_match('/[\x00-\x1F\x7F]/', $value) !== 0) {
            throw new \RuntimeException('Invalid configuration value');
        }
        return $value;
    }

    private static function checkUrl(mixed $url): void
    {
        $url = self::checkedString($url);
        $parts = parse_url($url);
        if ($parts === false || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) {
            throw new \RuntimeException('Invalid service URL');
        }
        // Outside services (Graph, Microsoft login, Turnstile) are HTTPS only. Plain http is accepted solely for
        // loopback hosts, which can only be local test doubles and never leave the machine.
        $scheme = strtolower($parts['scheme'] ?? '');
        $loopback = in_array(strtolower(trim($parts['host'], '[]')), ['127.0.0.1', 'localhost', '::1'], true);
        if ($scheme !== 'https' && !($scheme === 'http' && $loopback)) {
            throw new \RuntimeException('Service URL must use HTTPS');
        }
    }
}
