<?php
declare(strict_types=1);

namespace DnaSite;

final class GraphMailer
{
    public const RECIPIENT = 'sales@dnaexpressllc.com';

    public function __construct(private Config $config, private Storage $storage, private Http $http)
    {
    }

    public function send(array $fields): bool
    {
        $accessToken = $this->accessToken();
        $response = $this->http->post(
            rtrim($this->config->mail('graph_base'), '/') . '/v1.0/users/' . rawurlencode($this->config->mail('sender')) . '/sendMail',
            json_encode([
                'message' => [
                    'subject' => $fields['lang'] === 'es' ? 'Website quote request (ES)' : 'Website quote request (EN)',
                    'body' => ['contentType' => 'Text', 'content' => self::body($fields)],
                    'toRecipients' => [['emailAddress' => ['address' => self::RECIPIENT]]],
                    'replyTo' => [['emailAddress' => ['address' => $fields['email']]]],
                ],
                'saveToSentItems' => true,
            ], JSON_THROW_ON_ERROR),
            ['Content-Type: application/json', 'Authorization: Bearer ' . $accessToken]
        );
        return $response['status'] === 202;
    }

    private function accessToken(): string
    {
        return $this->storage->locked('graph_token.json', function ($file): string {
            $cached = Storage::readJson($file);
            if (is_int($cached['expires_at'] ?? null) && $cached['expires_at'] > time()
                && self::validAccessToken($cached['access_token'] ?? null)) {
                return $cached['access_token'];
            }
            $response = $this->http->post(
                rtrim($this->config->mail('login_base'), '/') . '/' . rawurlencode($this->config->mail('tenant_id')) . '/oauth2/v2.0/token',
                http_build_query([
                    'client_id' => $this->config->mail('client_id'),
                    'client_secret' => $this->config->mail('client_secret'),
                    'scope' => 'https://graph.microsoft.com/.default',
                    'grant_type' => 'client_credentials',
                ], '', '&', PHP_QUERY_RFC3986),
                ['Content-Type: application/x-www-form-urlencoded']
            );
            $data = json_decode($response['body'], true);
            if ($response['status'] !== 200 || !is_array($data) || !self::validAccessToken($data['access_token'] ?? null)
                || !is_int($data['expires_in'] ?? null) || $data['expires_in'] <= 0) {
                throw new \RuntimeException('Mail authentication failure');
            }
            Storage::write($file, json_encode([
                'access_token' => $data['access_token'],
                'expires_at' => time() + $data['expires_in'] - 60,
            ], JSON_THROW_ON_ERROR));
            return $data['access_token'];
        });
    }

    private static function validAccessToken(mixed $token): bool
    {
        return is_string($token) && preg_match('/\A[A-Za-z0-9._~+\/-]+=*\z/', $token) === 1;
    }

    private static function body(array $fields): string
    {
        $intro = $fields['lang'] === 'es' ? 'New quote request from the website (ES, ' : 'New quote request from the website (EN, ';
        $lines = [$intro . ($fields['form'] === 'full' ? 'full form)' : 'short form)'), ''];
        $labels = [
            'company' => 'Company', 'name' => 'Name', 'email' => 'Email', 'phone' => 'Phone',
            'pickup' => 'Pickup city/state', 'delivery' => 'Delivery city/state',
        ];
        if ($fields['form'] === 'full') {
            $labels += [
                'service' => 'Service', 'ready' => 'Ready date', 'often' => 'How often',
                'team' => 'Team service needed', 'appt' => 'Appointment required', 'notes' => 'Notes',
            ];
        }
        foreach ($labels as $key => $label) {
            $lines[] = $label . ': ' . ($fields[$key] === '' ? '-' : $fields[$key]);
        }
        $lines[] = '';
        $lines[] = 'Reply to this email to answer the requester.';
        return implode("\n", $lines);
    }
}
