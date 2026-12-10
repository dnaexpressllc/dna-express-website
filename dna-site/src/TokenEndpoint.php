<?php
declare(strict_types=1);

namespace DnaSite;

final class TokenEndpoint
{
    public static function run(): void
    {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
            header('Allow: GET');
            Response::send(405, 'invalid');
            return;
        }
        try {
            $config = Config::get();
            $storage = new Storage($config->string('data_dir'));
            $token = (new FormToken($config, $storage))->mint();
            // "w" = the server's minimum seconds between issue and submit, so the page waits exactly that long.
            Response::json(200, ['t' => $token, 'k' => $config->string('turnstile_sitekey'), 'w' => $config->limit('min_seconds')]);
            Housekeeping::run($config, $storage);
        } catch (\Throwable $exception) {
            error_log('DNA token endpoint: request failure.');
            Response::send(502, 'failed');
        }
    }
}
