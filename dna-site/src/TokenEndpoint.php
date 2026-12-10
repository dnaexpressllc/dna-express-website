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
            $token = (new FormToken($config, new Storage($config->string('data_dir'))))->mint();
            Response::json(200, ['t' => $token, 'k' => $config->string('turnstile_sitekey')]);
        } catch (\Throwable $exception) {
            error_log('DNA token endpoint: request failure.');
            Response::send(502, 'failed');
        }
    }
}
