<?php
declare(strict_types=1);

namespace DnaSite;

final class QuoteHandler
{
    private bool $mustLog = false;
    private string $language = 'en';
    private string $result = 'failed';
    private string $reason = 'exception';
    private Storage $storage;
    private string $ip;

    private function __construct(private Config $config)
    {
        $this->storage = new Storage($config->string('data_dir'));
        $this->ip = $_SERVER['REMOTE_ADDR'] ?? '';
    }

    public static function run(): void
    {
        $handler = new self(Config::get());
        try {
            [$status, $error] = $handler->handle();
        } catch (\Throwable $exception) {
            error_log('DNA quote handler: request failure.');
            [$status, $error] = $handler->outcome(502, 'failed', 'failed', 'exception');
        }
        if ($handler->mustLog) {
            try {
                (new Log($handler->config, $handler->storage))->write($handler->ip, $handler->result, $handler->reason);
            } catch (\Throwable $exception) {
                // Never change the visitor's outcome here: the mail may already have been sent.
                error_log('DNA quote handler: logging failure.');
            }
        }
        Response::send($status, $error, $handler->language);
        Housekeeping::run($handler->config, $handler->storage);
    }

    private function handle(): array
    {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            header('Allow: POST');
            return $this->outcome(405, 'invalid', 'invalid', 'method');
        }
        if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 10240) {
            return $this->outcome(413, 'invalid', 'too_large', 'size');
        }
        $body = file_get_contents('php://input', false, null, 0, 10241);
        if ($body === false) {
            throw new \RuntimeException('Cannot read request size');
        }
        if (strlen($body) > 10240) {
            return $this->outcome(413, 'invalid', 'too_large', 'size');
        }
        $this->mustLog = true;
        if (!Origin::allowed($_SERVER, $this->config->origins())) {
            return $this->outcome(400, 'invalid', 'invalid', 'origin');
        }
        // Do not access the parsed request until both body-size checks have passed.
        $fields = $_POST;
        $this->language = Validator::language($fields);
        $website = $fields['website'] ?? '';
        if (is_string($website) && $website !== '') {
            return $this->outcome(200, null, 'drop', 'honeypot');
        }
        // Count every POST per IP before any token or nonce work, so a flood cannot grow nonce storage.
        $limits = new RateLimiter($this->config, $this->storage);
        if (!$limits->countIp($this->ip)) {
            return $this->outcome(429, 'rate', 'rate', 'ip_limit');
        }
        $tokens = new FormToken($this->config, $this->storage);
        $token = $tokens->verify($fields['t'] ?? null);
        if ($token === null) {
            return $this->outcome(400, 'invalid', 'invalid', 'token');
        }
        if (time() - $token['issued'] < $this->config->limit('min_seconds')) {
            return $this->outcome(200, null, 'drop', 'too_fast');
        }
        if (!$tokens->consume($token['nonce'], $token['issued'])) {
            return $this->outcome(400, 'invalid', 'invalid', 'replay');
        }
        $validated = Validator::validate($fields);
        if ($validated === null) {
            return $this->outcome(400, 'invalid', 'invalid', 'validation');
        }
        $http = new Http();
        if (!(new Turnstile($this->config, $http))->verify($validated['cf-turnstile-response'], $this->ip)) {
            return $this->outcome(400, 'invalid', 'invalid', 'turnstile');
        }
        $mailer = new GraphMailer($this->config, $this->storage, $http);
        $result = $limits->sendWithinDailyLimit(static fn (): bool => $mailer->send($validated));
        if ($result === 'rate') {
            return $this->outcome(429, 'rate', 'rate', 'site_limit');
        }
        if ($result === 'failed') {
            return $this->outcome(502, 'failed', 'failed', 'mail');
        }
        return $this->outcome(200, null, 'sent', 'sent');
    }

    private function outcome(int $status, ?string $error, string $result, string $reason): array
    {
        $this->result = $result;
        $this->reason = $reason;
        return [$status, $error];
    }
}
