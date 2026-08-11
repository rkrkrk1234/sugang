import glob
import os
from collections import Counter

# --- 설정 ---
# 1. 캡챠 이미지가 있는 폴더 경로 (learn.py와 동일하게)
TRAIN_IMG_DIR = 'C:/Users/juno/Downloads/수강신청/문자'

# 2. 훈련 세트에 포함되어야 할 문자 (learn.py와 동일하게)
EXPECTED_CHARS = set('23456789ABCDEFGHIJKLMNPQRSTUVWXZ') # 총 35개

# 3. 캡챠 길이 (learn.py와 동일하게)
IMG_LENGTH = 6

# --- 분석 시작 ---
print(f"'{TRAIN_IMG_DIR}' 폴더 분석 시작...")

# 모든 문자를 저장할 카운터 생성
char_counter = Counter()

# 길이가 잘못된 파일 목록
wrong_length_files = []

# .png 파일 목록 가져오기
img_path_list = glob.glob(os.path.join(TRAIN_IMG_DIR, '*.png'))
total_files = len(img_path_list)

if total_files == 0:
    print(f"오류: 폴더에 .png 파일이 없습니다.")
else:
    print(f"총 {total_files}개의 .png 파일을 분석합니다.")
    
    # 각 파일을 순회하며 파일 이름(라벨) 분석
    for file_path in img_path_list:
        # 파일 이름만 추출 (예: 'A3B5K9.png')
        basename = os.path.basename(file_path)
        
        # 확장자(.png)를 제거한 라벨 추출 (예: 'A3B5K9')
        label = os.path.splitext(basename)[0]
        
        # 1. 라벨 길이 검사
        if len(label) != IMG_LENGTH:
            wrong_length_files.append(basename)
        
        # 2. 카운터에 문자열을 통째로 업데이트
        # (예: 'A3B5K9' -> A 1개, 3 1개, B 1개, 5 1개, K 1개, 9 1개 추가)
        char_counter.update(label)
        
    # --- 결과 출력 ---
    print("\n" + "="*30)
    print("  문자 빈도 분석 결과 (Top 10)")
    print("="*30)
    
    # 가장 많이 등장한 문자 10개
    for char, count in char_counter.most_common(10):
        print(f"  '{char}' : {count} 번")
    if len(char_counter) > 10:
        print("  ...")

    print("\n" + "="*30)
    print("  분석 요약")
    print("="*30)
    
    # 3. 고유 문자 개수 (가장 중요!)
    found_chars_set = set(char_counter.keys())
    print(f"  총 고유 문자 개수: {len(found_chars_set)} 개")
    
    # 4. learn.py 오류와 비교
    print(f"  (예상 개수: {len(EXPECTED_CHARS)} 개)")
    
    if len(found_chars_set) != len(EXPECTED_CHARS):
        print(f"\n  [!!!] 'Shape mismatch' 오류 원인입니다.")
        print(f"  모델은 {len(EXPECTED_CHARS)}개를 예상했지만, 실제 파일에는 {len(found_chars_set)} 종류의 문자만 있습니다.")

        # 5. 등장하지 않은 문자
        missing_chars = EXPECTED_CHARS - found_chars_set
        if missing_chars:
            print(f"\n  [등장하지 않은 문자 (총 {len(missing_chars)}개)]")
            print(f"  {sorted(list(missing_chars))}")

        # 6. 예상 외의 문자
        extra_chars = found_chars_set - EXPECTED_CHARS
        if extra_chars:
            print(f"\n  [예상 외의 문자 (총 {len(extra_chars)}개)]")
            print(f"  {sorted(list(extra_chars))}")
            print("  (예: '0'이 포함되었거나, 'captcha_001.png' 같은 파일이 섞여있음)")

    # 7. 길이가 잘못된 파일
    if wrong_length_files:
        print(f"\n  [!!!] 길이가 {IMG_LENGTH}자리가 아닌 파일 (총 {len(wrong_length_files)}개)")
        # 너무 많으면 5개만 출력
        for i, fname in enumerate(wrong_length_files[:5]):
            print(f"  - {fname} (길이 {len(os.path.splitext(fname)[0])})")
        if len(wrong_length_files) > 5:
            print("  ... (등)")
        print("  (이 파일들을 삭제하거나 이름을 수정해야 'InvalidArgumentError'가 해결됩니다.)")