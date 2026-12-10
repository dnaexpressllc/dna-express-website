<?php
declare(strict_types=1);

namespace DnaSite;

final class Messages
{
    public static function page(?string $error, string $language): string
    {
        // Only these literal values can select a language, status or navigation URL.
        $language = $language === 'es' ? 'es' : 'en';
        $messages = self::load($language);
        $key = $error === null ? 'success' : ($error === 'rate' ? 'rate' : 'failure');
        $back = $language === 'es' ? '/es/#quote' : '/#quote';
        return '<!doctype html><html lang="' . $language . '"><head><meta charset="utf-8">'
            . '<meta name="viewport" content="width=device-width, initial-scale=1">'
            . '<title>' . self::render($messages['title']) . '</title>'
            . '<link rel="stylesheet" href="/assets/css/site.css"></head><body class="page-plain"><main class="section">'
            . '<div class="wrap wrap--880 stack-20"><h1 class="h2">' . self::render($messages['title']) . '</h1>'
            . '<p class="form-msg ' . ($key === 'success' ? 'form-msg--success' : 'form-msg--error') . '">'
            . self::render($messages[$key]) . '</p>'
            . '<p><a href="' . $back . '">' . self::render($messages['back']) . '</a></p>'
            . '</div></main></body></html>';
    }

    private static function load(string $language): array
    {
        try {
            $text = file_get_contents(dirname(__DIR__) . '/generated/messages.json');
            if ($text === false) {
                throw new \RuntimeException('Messages unavailable');
            }
            $all = json_decode($text, true, 512, JSON_THROW_ON_ERROR);
            $messages = $all[$language] ?? null;
            if (!is_array($messages)) {
                throw new \RuntimeException('Invalid messages');
            }
            foreach (['title', 'success', 'failure', 'rate', 'back'] as $key) {
                if (!is_string($messages[$key] ?? null)) {
                    throw new \RuntimeException('Invalid message');
                }
            }
            return $messages;
        } catch (\Throwable $exception) {
            error_log('DNA form handler: messages unavailable.');
            return [
                'title' => 'DNA Express',
                'success' => 'Thanks. Your request went to our team.',
                'failure' => 'Something went wrong. Email [[sales@dnaexpressllc.com]].',
                'rate' => 'Too many requests. Try again later or [[email us]].',
                'back' => 'home page',
            ];
        }
    }

    private static function render(string $text): string
    {
        $escaped = htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        return preg_replace('/\[\[([^\[\]]*)\]\]/u', '<a href="mailto:' . GraphMailer::RECIPIENT . '">$1</a>', $escaped) ?? '';
    }
}
