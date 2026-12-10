"""Focused image tests: python -m unittest services/omr/test_compact_card.py."""
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('card_reader', Path(__file__).with_name('read-card.py'))
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)


def profile_for(template, questions=10):
    module = (ROOT / 'lib/compact-assessment.mjs').as_uri()
    code = f"import {{ compactCardProfile }} from '{module}'; process.stdout.write(JSON.stringify(compactCardProfile('{template}', {questions})));"
    return json.loads(subprocess.check_output(['node', '--input-type=module', '-e', code], text=True))


def card(profile, marked=True, questions=10, canvas=(1500, 1200)):
    image = np.full((canvas[0], canvas[1], 3), 255, np.uint8)
    scale, origin = 6, (440, 320)
    payload = 'CBS1:00000000-0000-4000-8000-000000000001:0123456789abcdef0123'
    qr = cv2.QRCodeEncoder_create().encode(payload)
    qr = cv2.resize(qr, (210, 210), interpolation=cv2.INTER_NEAREST)
    image[340:550, 200:410] = cv2.cvtColor(qr, cv2.COLOR_GRAY2BGR)
    half = round(profile['markerSizeMm'] * scale / 2)
    for x in [0, profile['widthMm']]:
        for y in [0, profile['heightMm']]:
            cx, cy = round(origin[0] + x * scale), round(origin[1] + y * scale)
            cv2.rectangle(image, (cx - half, cy - half), (cx + half, cy + half), (0, 0, 0), -1)
    for index in range(questions):
        column, row = divmod(index, profile['rowsPerColumn'])
        for option in range(len(profile['labels'])):
            center = (round(origin[0] + (profile['columnStartsMm'][column] + option * profile['columnSpacingMm']) * scale),
                      round(origin[1] + (profile['firstRowMm'] + row * profile['rowSpacingMm']) * scale))
            cv2.circle(image, center, round(profile['radiusMm'] * scale), (0, 0, 0), 2)
            (text_width, text_height), _ = cv2.getTextSize(profile['labels'][option], cv2.FONT_HERSHEY_SIMPLEX, .27, 1)
            cv2.putText(image, profile['labels'][option],
                        (center[0] - text_width // 2, center[1] + text_height // 2),
                        cv2.FONT_HERSHEY_SIMPLEX, .27, (140, 140, 140), 1, cv2.LINE_AA)
            if marked and option == index % len(profile['labels']):
                cv2.circle(image, center, round(profile['radiusMm'] * scale * .85), (0, 0, 0), -1)
    return image


def standard_judgment_card(question_count=10, marked=True):
    """Synthetic photo for the regular (non-compact) Certo/Errado sheet."""
    image = np.full((1600, 2000, 3), 255, np.uint8)
    payload = 'CBS1:00000000-0000-4000-8000-000000000001:0123456789abcdef0123'
    qr = cv2.QRCodeEncoder_create().encode(payload)
    qr = cv2.resize(qr, (220, 220), interpolation=cv2.INTER_NEAREST)
    image[80:300, 80:300] = cv2.cvtColor(qr, cv2.COLOR_GRAY2BGR)
    columns = min(6, int(np.ceil(question_count / 15)))
    rows_per_column = int(np.ceil(question_count / columns))
    for column in range(columns):
        for row in range(rows_per_column):
            index = column * rows_per_column + row
            if index >= question_count:
                continue
            y = 450 + row * 55
            for option, x in enumerate((350 + column * 260, 398 + column * 260)):
                cv2.circle(image, (x, y), 14, (0, 0, 0), 2)
                label = 'CE'[option]
                (text_width, text_height), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, .4, 1)
                cv2.putText(image, label, (x - text_width // 2, y + text_height // 2),
                            cv2.FONT_HERSHEY_SIMPLEX, .4, (0, 0, 0), 1, cv2.LINE_AA)
                if marked and option == index % 2:
                    cv2.circle(image, (x, y), 11, (0, 0, 0), -1)
    return image


def standard_five_option_card(question_count=100):
    """Synthetic photo with the same column-major order as the printed A-E grid."""
    image = np.full((1750, 1700, 3), 255, np.uint8)
    payload = 'CBS1:00000000-0000-4000-8000-000000000001:0123456789abcdef0123'
    qr = cv2.QRCodeEncoder_create().encode(payload)
    qr = cv2.resize(qr, (220, 220), interpolation=cv2.INTER_NEAREST)
    image[80:300, 80:300] = cv2.cvtColor(qr, cv2.COLOR_GRAY2BGR)
    columns = min(4, int(np.ceil(question_count / 15)))
    rows_per_column = int(np.ceil(question_count / columns))
    for index in range(question_count):
        column, row = divmod(index, rows_per_column)
        for option in range(5):
            x, y = 220 + column * 350 + option * 42, 370 + row * 50
            cv2.circle(image, (x, y), 17, (0, 0, 0), 2)
            label = 'ABCDE'[option]
            (text_width, text_height), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, .45, 1)
            cv2.putText(image, label, (x - text_width // 2, y + text_height // 2),
                        cv2.FONT_HERSHEY_SIMPLEX, .45, (0, 0, 0), 1, cv2.LINE_AA)
            if option == index % 5:
                cv2.circle(image, (x, y), 13, (0, 0, 0), -1)
    if question_count == 100:
        # A circular stray mark before the last row must not hide item 100.
        cv2.circle(image, (1215, 1570), 17, (0, 0, 0), 2)
    return image


class CompactCardReading(unittest.TestCase):
    def read(self, image, profile):
        with tempfile.TemporaryDirectory() as directory:
            path = str(Path(directory) / 'photo.png')
            cv2.imwrite(path, image)
            return reader.read_card(path, profile)

    def test_thirty_question_card_reads_three_blocks_in_order(self):
        profile = profile_for('compacto-30-v1', 30)
        result = self.read(card(profile, questions=30), profile)
        self.assertFalse(result['requiresReview'])
        self.assertEqual([row['selectedLabels'] for row in result['answers']],
                         [[profile['labels'][index % len(profile['labels'])]] for index in range(30)])

    def test_fifty_question_card_reads_four_blocks_in_order(self):
        profile = profile_for('compacto-50-v1', 50)
        # O modelo de 50 questões é mais largo (136 mm): a tela precisa de mais espaço.
        result = self.read(card(profile, questions=50, canvas=(1500, 1400)), profile)
        self.assertFalse(result['requiresReview'])
        self.assertEqual([row['selectedLabels'] for row in result['answers']],
                         [[profile['labels'][index % len(profile['labels'])]] for index in range(50)])

    def test_photo_with_two_cards_is_split_and_each_card_is_read(self):
        profile = profile_for('compacto-30-v1', 30)
        marked = card(profile, marked=True, questions=30)
        blank = card(profile, marked=False, questions=30)
        # Dois cartões empilhados no espaçamento de 128 mm (6 px/mm), como no A4.
        gap = round(128 * 6)
        sheet = np.full((gap + marked.shape[0], marked.shape[1], 3), 255, np.uint8)
        sheet[:marked.shape[0]] = marked
        sheet[gap:] = np.minimum(sheet[gap:], blank)
        expected = [[profile['labels'][index % len(profile['labels'])]] for index in range(30)]
        with tempfile.TemporaryDirectory() as directory:
            photo = str(Path(directory) / 'sheet.png')
            cv2.imwrite(photo, sheet)
            cards = reader.split_photo_cards(photo, directory)
            self.assertEqual(len(cards), 2)
            first = reader.read_card(cards[0]['file'], profile)
            second = reader.read_card(cards[1]['file'], profile)
        self.assertFalse(first['requiresReview'])
        self.assertEqual([row['selectedLabels'] for row in first['answers']], expected)
        self.assertTrue(second['requiresReview'])
        self.assertEqual(sum(bool(row['selectedLabels']) for row in second['answers']), 0)

    def test_single_card_photo_is_not_split(self):
        profile = profile_for('compacto-10-v1')
        with tempfile.TemporaryDirectory() as directory:
            photo = str(Path(directory) / 'single.png')
            cv2.imwrite(photo, card(profile))
            self.assertEqual(reader.split_photo_cards(photo, directory), [])

    def test_small_photo_from_phone_or_message_is_read(self):
        # Foto reduzida (~480 px de largura, como em mensagens) e leve compressão.
        profile = profile_for('compacto-10-v1')
        image = cv2.resize(card(profile), None, fx=.4, fy=.4, interpolation=cv2.INTER_AREA)
        image = cv2.GaussianBlur(image, (3, 3), .8)
        ok, encoded = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 90])
        self.assertTrue(ok)
        result = self.read(cv2.imdecode(encoded, cv2.IMREAD_COLOR), profile)
        self.assertFalse(result['requiresReview'])
        self.assertEqual([row['selectedLabels'] for row in result['answers']],
                         [[profile['labels'][index % len(profile['labels'])]] for index in range(10)])

    def test_two_formats_and_rotated_photo(self):
        for template in ('compacto-10-v1', 'certo-errado-10-v1'):
            profile = profile_for(template)
            image = card(profile)
            for picture in (image, cv2.rotate(image, cv2.ROTATE_90_CLOCKWISE)):
                result = self.read(picture, profile)
                self.assertFalse(result['requiresReview'])
                self.assertEqual([row['selectedLabels'] for row in result['answers']],
                                 [[profile['labels'][index % len(profile['labels'])]] for index in range(10)])

    def test_blurred_or_dark_photo_requires_review_without_changing_marks(self):
        profile = profile_for('compacto-10-v1')
        image = card(profile)
        self.assertEqual(reader.image_quality(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)), [])
        self.assertNotIn('qualityIssues', self.read(image, profile))
        dark = (image * 0.25).astype(np.uint8)
        self.assertEqual(reader.image_quality(cv2.cvtColor(dark, cv2.COLOR_BGR2GRAY)), ['escura'])
        blurred = cv2.GaussianBlur(image, (31, 31), 0)
        self.assertIn('desfocada', reader.image_quality(cv2.cvtColor(blurred, cv2.COLOR_BGR2GRAY)))
        result = reader.with_quality({'answers': [{'selectedLabels': ['A'], 'status': 'recognized'}], 'requiresReview': False}, ['desfocada'])
        self.assertTrue(result['requiresReview'])
        self.assertEqual(result['answers'][0]['selectedLabels'], ['A'])
        self.assertIn('Fotografe novamente', result['reviewReason'])
        self.assertIn('desfocada', reader.recapture_hint(['desfocada']))

    def test_missing_registration_and_blank_responses_require_review(self):
        profile = profile_for('compacto-10-v1')
        blank = self.read(card(profile, False), profile)
        self.assertTrue(blank['requiresReview'])
        self.assertTrue(all(row['status'] == 'blank' for row in blank['answers']))
        missing = card(profile)
        x, y = round(440 + profile['widthMm'] * 6), round(320 + profile['heightMm'] * 6)
        cv2.rectangle(missing, (x-16, y-16), (x+16, y+16), (255, 255, 255), -1)
        result = self.read(missing, profile)
        self.assertTrue(result['requiresReview'])
        self.assertEqual(result['answers'], [])

    def test_small_squashed_qr_from_scanner_app_is_decoded(self):
        # CamScanner-like page: ~2 px per module and the height shrunk ~13%.
        payload = 'CBS1:00000000-0000-4000-8000-000000000001:0123456789abcdef0123'
        qr = cv2.resize(cv2.QRCodeEncoder_create().encode(payload), (70, 61), interpolation=cv2.INTER_AREA)
        image = np.full((1340, 1000), 255, np.uint8)
        image[157:218, 884:954] = qr
        image = cv2.cvtColor(cv2.GaussianBlur(image, (3, 3), .8), cv2.COLOR_GRAY2BGR)
        self.assertEqual(cv2.QRCodeDetector().detectAndDecode(image)[0], '')
        with tempfile.TemporaryDirectory() as directory:
            path = str(Path(directory) / 'photo.png')
            cv2.imwrite(path, image)
            self.assertEqual(reader.read_card(path, qr_only=True), {'qrPayload': payload})

    def test_grid_drops_footer_rows_and_restores_a_missed_row(self):
        rows = [[(180, 375 + row * 25, 10), (208, 375 + row * 25, 10)] for row in range(15)]
        second = [[(x + 145, y, r) for x, y, r in group] for index, group in enumerate(rows) if index not in (2, 3)]
        footer = [(273, 1456, 8), (307, 1459, 10)]
        ordered = reader.order_groups_by_column(rows + second + [footer])
        self.assertEqual(len(ordered), 30)
        self.assertEqual(ordered[17:19], [[(325, 425, 10), (353, 425, 10)], [(325, 450, 10), (353, 450, 10)]])
        self.assertTrue(all(group[0][1] < 800 for group in ordered))

    def test_regular_judgment_sheet_reads_slightly_rotated_photo(self):
        for count, angle in ((30, 2.5), (100, -3)):
            matrix = cv2.getRotationMatrix2D((1000, 800), angle, 1)
            rotated = cv2.warpAffine(standard_judgment_card(count), matrix, (2000, 1600), borderValue=(255, 255, 255))
            result = self.read(rotated, {'labels': ['C', 'E']})
            self.assertFalse(result['requiresReview'])
            self.assertEqual(
                [row['selectedLabels'] for row in result['answers']],
                [['C' if index % 2 == 0 else 'E'] for index in range(count)],
            )

    def test_regular_judgment_sheet_reads_certo_and_errado(self):
        result = self.read(standard_judgment_card(), {'labels': ['C', 'E']})
        self.assertFalse(result['requiresReview'])
        self.assertEqual(
            [row['selectedLabels'] for row in result['answers']],
            [['C' if index % 2 == 0 else 'E'] for index in range(10)],
        )

    def test_regular_judgment_sheet_does_not_count_printed_letters_as_marks(self):
        result = self.read(standard_judgment_card(marked=False), {'labels': ['C', 'E']})
        self.assertTrue(result['requiresReview'])
        self.assertTrue(all(row['status'] == 'blank' for row in result['answers']))

    def test_regular_judgment_sheet_reads_six_vertical_blocks_in_question_order(self):
        result = self.read(standard_judgment_card(100), {'labels': ['C', 'E']})
        self.assertFalse(result['requiresReview'])
        self.assertEqual(len(result['answers']), 100)
        self.assertEqual(
            [row['selectedLabels'] for row in result['answers']],
            [['C' if index % 2 == 0 else 'E'] for index in range(100)],
        )

    def test_regular_five_option_sheet_reads_four_vertical_blocks_in_question_order(self):
        result = self.read(standard_five_option_card(), {'labels': list('ABCDE')})
        self.assertFalse(result['requiresReview'])
        self.assertEqual(len(result['answers']), 100)
        self.assertEqual(
            [row['selectedLabels'] for row in result['answers']],
            [[list('ABCDE')[index % 5]] for index in range(100)],
        )


if __name__ == '__main__':
    unittest.main()
