<?php
declare(strict_types=1);

namespace DnaSite;

final class Turnstile
{
    public function __construct(private Config $config, private Http $http)
    {
    }

    public function verify(string $token, string $ip): bool
    {
        if ($token === '') {
            return false;
        }
        $response = $this->http->post($this->config->string('turnstile_verify_url'), http_build_query([
            'secret' => $this->config->string('turnstile_secret'),
            'response' => $token,
            'remoteip' => $ip,
        ], '', '&', PHP_QUERY_RFC3986), ['Content-Type: application/x-www-form-urlencoded']);
        $data = json_decode($response['body'], true);
        return $response['status'] === 200 && is_array($data) && ($data['success'] ?? null) === true;
    }
}
