// SPDX-License-Identifier: MIT
pragma solidity ^0.8.22;

import "@openzeppelin/contracts-upgradeable/token/ERC721/ERC721Upgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/cryptography/EIP712Upgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/NoncesUpgradeable.sol";
import "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import "@openzeppelin/contracts/utils/Strings.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title ReplateQuest
/// @notice On-chain grocery receipt verification and paid AI meal analysis on Base
/// @dev UUPS upgradeable, pausable, reentrancy-protected
contract ReplateQuest is
    Initializable,
    ERC721Upgradeable,
    UUPSUpgradeable,
    PausableUpgradeable,
    ReentrancyGuardUpgradeable,
    EIP712Upgradeable,
    NoncesUpgradeable
{
    using Strings for uint256;
    using SafeERC20 for IERC20;
    // ─── Phase System ────────────────────────────────────────────────
    // Legacy phase storage is retained only for UUPS layout compatibility.
    enum Phase { FREE, PAID }
    Phase internal currentPhase;

    // ─── Structs ─────────────────────────────────────────────────────
    struct Receipt {
        uint256 timestamp;
        uint8   healthScore;
        uint8   nutritionScore;
        uint8   totalItems;
        uint8   healthyItems;
        uint8   unhealthyItems;
        uint16  fruitVegGrams;
        uint8   householdSize;
        uint8   daysCovered;
        uint256 pointsEarned;
    }

    struct ReceiptAuthorization {
        address user;
        bytes32 receiptHash;
        uint8 totalItems;
        uint8 healthyItems;
        uint8 unhealthyItems;
        uint16 fruitVegGrams;
        uint8 householdSize;
        uint8 daysCovered;
        uint256 deadline;
    }

    struct WeeklyReport {
        uint256 totalPoints;
        uint8   receiptCount;
        uint8   avgHealthScore;
        uint8   avgNutritionScore;
    }

    // ─── Addresses ───────────────────────────────────────────────────
    address public validator;
    address public pendingValidator;
    address public devWallet;
    address public pendingDevWallet;
    IERC20  public usdc;
    uint256 private nextTokenId;

    // ─── Pools ───────────────────────────────────────────────────────
    // Legacy reward pool storage, retained only for UUPS layout compatibility.
    uint256 internal weeklyPool;
    uint256 internal devFund;

    // ─── Constants ───────────────────────────────────────────────────
    uint16  constant DAILY_FRUIT_VEG_PER_PERSON = 300;
    uint8   constant MIN_HEALTHY_SCORE          = 60;
    uint256 constant BASE_POINTS                = 50;
    uint256 constant POINTS_DIVISOR              = 10;
    uint256 constant MEAL_ANALYSIS_FEE          = 10_000; // 0.01 USDC

    // ─── EIP-712 Typehashes ──────────────────────────────────────────
    bytes32 constant RECEIPT_TYPEHASH = keccak256(
        "SubmitReceipt(address user,bytes32 receiptHash,uint8 totalItems,uint8 healthyItems,uint8 unhealthyItems,uint16 fruitVegGrams,uint8 householdSize,uint8 daysCovered,uint256 nonce,uint256 deadline)"
    );

    // ─── Mappings ────────────────────────────────────────────────────
    mapping(address => Receipt[])                         public receipts;
    mapping(address => uint256)                           public totalPoints;
    mapping(address => uint256)                           public streak;
    mapping(address => bool)                              public hasBadge;
    mapping(address => mapping(uint256 => WeeklyReport))  public weeklyReports;

    // ─── Security Mappings ───────────────────────────────────────────
    // Legacy storage, retained only for UUPS layout compatibility.
    mapping(uint256 => bool)                             internal weekDistributed;
    mapping(address => mapping(uint256 => bool))         internal weekFinalized;
    mapping(address => uint256)                          internal lastReceiptDay;

    // ─── Legacy Check-in Storage (read-only history) ─────────────────
    mapping(address => uint256)                          public lastCheckInDay;
    mapping(address => uint256)                          public checkInStreak;
    mapping(address => uint256)                          public totalCheckIns;

    // ─── Meal Analysis Fee ───────────────────────────────────────────
    /// @notice USDC (6 decimals) charged by analyzeMeal. Reuses the legacy FEE slot.
    /// @custom:oz-renamed-from FEE
    uint256 public mealAnalysisFee;
    // Appended after all V3 storage to preserve the upgradeable layout.
    mapping(bytes32 => bool) public usedReceiptHashes;
    // Appended after all existing storage to preserve the UUPS layout.
    mapping(bytes32 => bool) internal questXpClaimed;
    // Appended after all existing storage to preserve the UUPS layout.
    mapping(address => uint256) internal lastFinalizedWeek;
    // Appended after all existing storage to preserve the UUPS layout.
    string public badgeBaseURI;
    // Appended after all existing storage to preserve the UUPS layout.
    uint256 public totalMealAnalyses;
    mapping(address => uint256) public mealAnalysisCount;

    // ─── Events ──────────────────────────────────────────────────────
    event ReceiptSubmitted(
        address indexed user,
        uint8   healthScore,
        uint8   nutritionScore,
        uint256 pointsEarned,
        uint256 expectedGrams,
        uint16  actualGrams
    );
    event BadgeMinted(address indexed user, uint256 tokenId);
    event ValidatorTransferInitiated(address indexed current, address indexed pending);
    event ValidatorTransferAccepted(address indexed oldValidator, address indexed newValidator);
    event DevWalletTransferInitiated(address indexed current, address indexed pending);
    event DevWalletTransferAccepted(address indexed oldWallet, address indexed newWallet);
    event USDCAddressUpdated(address indexed oldAddress, address indexed newAddress);
    event MealAnalysisFeeUpdated(uint256 oldFee, uint256 newFee);
    /// @notice A paid AI meal analysis request. The backend runs the analysis only for this event.
    event MealAnalysisRequested(
        address indexed user,
        bytes32 indexed imageHash,
        uint256 indexed requestId,
        uint256 fee
    );
    event ReceiptHashConsumed(address indexed user, bytes32 indexed receiptHash);
    event BadgeBaseURIUpdated(string oldBaseURI, string newBaseURI);
    event ReceiptVerified(
        bytes32 indexed receiptHash,
        address indexed user,
        uint8 healthScore,
        uint8 nutritionScore,
        uint256 pointsEarned,
        uint8 totalItems,
        uint8 healthyItems,
        uint8 unhealthyItems,
        uint16 fruitVegGrams,
        uint256 expectedGrams
    );

    // ─── Modifiers ───────────────────────────────────────────────────
    modifier onlyValidator() {
        require(msg.sender == validator, "Unauthorized");
        _;
    }

    // ─── Initializer (replaces constructor for UUPS) ─────────────────
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _usdc, address _devWallet) public initializer {
        __ERC721_init("ReplateBadge", "RPB");
        __UUPSUpgradeable_init();
        __Pausable_init();
        __ReentrancyGuard_init();
        __EIP712_init("ReplateQuest", "1");
        __Nonces_init();

        validator    = msg.sender;
        devWallet    = _devWallet;
        usdc         = IERC20(_usdc);
        currentPhase = Phase.FREE;
        mealAnalysisFee = MEAL_ANALYSIS_FEE;
    }

    /// @notice V5 initializer — enables paid on-chain meal analysis requests (0.01 USDC)
    function initializeMealAnalysis() public reinitializer(5) {
        mealAnalysisFee = MEAL_ANALYSIS_FEE;
    }


    // ─── UUPS Upgrade Authorization ──────────────────────────────────
    /// @dev Only validator can authorize upgrades
    function _authorizeUpgrade(address newImplementation) internal override onlyValidator {}

    // ─── Emergency Controls ──────────────────────────────────────────

    /// @notice Pause all state-changing functions in case of emergency
    function pause() external onlyValidator {
        _pause();
    }

    /// @notice Resume normal operations
    function unpause() external onlyValidator {
        _unpause();
    }

    // ─── Core Function ───────────────────────────────────────────────

    function _checkAndMintBadge(address user, uint8 healthScore, uint8 nutritionScore) internal {
        if (balanceOf(user) == 0 && healthScore >= MIN_HEALTHY_SCORE && nutritionScore >= 60) {
            hasBadge[user] = true;
            nextTokenId++;
            _mint(user, nextTokenId);
            emit BadgeMinted(user, nextTokenId);
        }
    }

    /// @notice Badge metadata is externally hosted and controlled by the validator.
    function setBadgeBaseURI(string calldata newBaseURI) external onlyValidator {
        emit BadgeBaseURIUpdated(badgeBaseURI, newBaseURI);
        badgeBaseURI = newBaseURI;
    }

    /// @notice Achievement badges are soulbound and cannot be transferred.
    function _update(address to, uint256 tokenId, address auth)
        internal
        override
        returns (address)
    {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) revert("Badge is soulbound");
        return super._update(to, tokenId, auth);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return string.concat(badgeBaseURI, tokenId.toString());
    }

    /// @notice Meta-transaction receipt submission: user signs EIP-712 message, anyone can relay
    function submitReceiptWithSig(
        address user,
        bytes32 receiptHash,
        uint8   totalItems,
        uint8   healthyItems,
        uint8   unhealthyItems,
        uint16  fruitVegGrams,
        uint8   householdSize,
        uint8   daysCovered,
        uint256 deadline,
        bytes calldata signatures
    ) external whenNotPaused nonReentrant {

        require(user != address(0),                             "Invalid user address");
        require(receiptHash != bytes32(0),                      "Invalid receipt hash");
        require(!usedReceiptHashes[receiptHash],                "Receipt already used");
        require(block.timestamp <= deadline,                    "Signature expired");
        require(totalItems > 0,                                 "Empty receipt");
        require(healthyItems + unhealthyItems <= totalItems,    "Item count mismatch");
        require(householdSize >= 1 && householdSize <= 10,      "Household size must be 1-10");
        require(daysCovered >= 1 && daysCovered <= 30,          "Days covered must be 1-30");

        ReceiptAuthorization memory authorization = ReceiptAuthorization({
            user: user,
            receiptHash: receiptHash,
            totalItems: totalItems,
            healthyItems: healthyItems,
            unhealthyItems: unhealthyItems,
            fruitVegGrams: fruitVegGrams,
            householdSize: householdSize,
            daysCovered: daysCovered,
            deadline: deadline
        });
        _verifyReceiptAuthorization(authorization, signatures);

        usedReceiptHashes[receiptHash] = true;
        emit ReceiptHashConsumed(user, receiptHash);

        _processReceipt(authorization);
    }

    function _verifyReceiptAuthorization(
        ReceiptAuthorization memory authorization,
        bytes calldata signatures
    ) internal {
        (bytes memory userSignature, bytes memory validatorSignature) =
            abi.decode(signatures, (bytes, bytes));
        bytes32 digest = _receiptDigest(authorization, _useNonce(authorization.user));
        require(SignatureChecker.isValidSignatureNow(authorization.user, digest, userSignature), "Invalid user signature");
        require(SignatureChecker.isValidSignatureNow(validator, digest, validatorSignature), "Invalid validator attestation");
    }

    /// @dev Internal: build the receipt authorization digest.
    function _receiptDigest(
        ReceiptAuthorization memory authorization,
        uint256 currentNonce
    ) internal view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(
            RECEIPT_TYPEHASH,
            authorization.user,
            authorization.receiptHash,
            authorization.totalItems,
            authorization.healthyItems,
            authorization.unhealthyItems,
            authorization.fruitVegGrams,
            authorization.householdSize,
            authorization.daysCovered,
            currentNonce,
            authorization.deadline
        ));

        return _hashTypedDataV4(structHash);
    }

    /// @dev Internal: process receipt data for submitReceiptWithSig
    function _processReceipt(
        ReceiptAuthorization memory authorization
    ) internal {
        uint8 healthScore = _calcHealthScore(
            authorization.totalItems,
            authorization.healthyItems,
            authorization.unhealthyItems
        );

        uint256 expectedGrams = uint256(authorization.householdSize)
                              * uint256(authorization.daysCovered)
                              * DAILY_FRUIT_VEG_PER_PERSON;

        uint256 weekNum = block.timestamp / 7 days;

        uint8 nutritionScore = _calcNutritionScore(authorization.fruitVegGrams, expectedGrams);
        uint256 points = _calcPoints(
            healthScore,
            authorization.totalItems,
            authorization.healthyItems,
            nutritionScore
        );

        receipts[authorization.user].push(Receipt({
            timestamp:      block.timestamp,
            healthScore:    healthScore,
            nutritionScore: nutritionScore,
            totalItems:     authorization.totalItems,
            healthyItems:   authorization.healthyItems,
            unhealthyItems: authorization.unhealthyItems,
            fruitVegGrams:  authorization.fruitVegGrams,
            householdSize:  authorization.householdSize,
            daysCovered:    authorization.daysCovered,
            pointsEarned:   points
        }));

        totalPoints[authorization.user] += points;

        WeeklyReport storage report = weeklyReports[authorization.user][weekNum];
        report.receiptCount     += 1;
        report.totalPoints      += points;
        report.avgHealthScore    = _updateAvg(report.avgHealthScore,    healthScore,    report.receiptCount);
        report.avgNutritionScore = _updateAvg(report.avgNutritionScore, nutritionScore, report.receiptCount);

        emit ReceiptSubmitted(
            authorization.user,
            healthScore,
            nutritionScore,
            points,
            expectedGrams,
            authorization.fruitVegGrams
        );
        _emitReceiptVerified(authorization, healthScore, nutritionScore, points, expectedGrams);

        _checkAndMintBadge(authorization.user, healthScore, nutritionScore);
    }

    function _emitReceiptVerified(
        ReceiptAuthorization memory authorization,
        uint8 healthScore,
        uint8 nutritionScore,
        uint256 points,
        uint256 expectedGrams
    ) internal {
        emit ReceiptVerified(
            authorization.receiptHash,
            authorization.user,
            healthScore,
            nutritionScore,
            points,
            authorization.totalItems,
            authorization.healthyItems,
            authorization.unhealthyItems,
            authorization.fruitVegGrams,
            expectedGrams
        );
    }

    // ─── AI Meal Analysis ────────────────────────────────────────────

    /// @notice Pay for one AI meal analysis of the photo with this SHA-256 hash.
    /// @dev Requires a USDC allowance of mealAnalysisFee for this contract. The fee goes
    ///      straight to devWallet; the contract holds no funds. The photo never goes on-chain.
    function analyzeMeal(bytes32 imageHash) external whenNotPaused nonReentrant returns (uint256 requestId) {
        require(imageHash != bytes32(0), "Invalid image hash");
        uint256 fee = mealAnalysisFee;
        require(fee > 0, "Meal analysis disabled");

        requestId = ++totalMealAnalyses;
        mealAnalysisCount[msg.sender] += 1;
        usdc.safeTransferFrom(msg.sender, devWallet, fee);

        emit MealAnalysisRequested(msg.sender, imageHash, requestId, fee);
    }

    // ─── Internal Calculation Functions ──────────────────────────────

    function _calcHealthScore(
        uint8 totalItems,
        uint8 healthyItems,
        uint8 unhealthyItems
    ) internal pure returns (uint8) {
        uint8   neutralItems = totalItems - healthyItems - unhealthyItems;
        uint256 rawScore     = (uint256(healthyItems) * 10) + (uint256(neutralItems) * 5);
        uint256 maxScore     = uint256(totalItems) * 10;
        uint256 score        = (rawScore * 100) / maxScore;
        if (score > 100) score = 100;
        return uint8(score);
    }

    /// @dev WHO standard: 300g fruit/veg per person per day
    ///      Over-buying is penalized to discourage food waste
    function _calcNutritionScore(
        uint16 actualGrams,
        uint256 expectedGrams
    ) internal pure returns (uint8) {
        if (expectedGrams == 0) return 75;
        if (actualGrams == 0)   return 10;

        uint256 ratio = (uint256(actualGrams) * 100) / uint256(expectedGrams);

        if      (ratio < 30)   return 10;  // Way too low ❌❌
        else if (ratio < 50)   return 40;  // Insufficient ❌
        else if (ratio < 80)   return 75;  // Acceptable ⚠️
        else if (ratio <= 120) return 100; // Ideal range ✅
        else if (ratio <= 150) return 75;  // Slightly over ⚠️
        else                   return 40;  // Waste risk ❌
    }

    function _calcPoints(
        uint8 healthScore,
        uint8 totalItems,
        uint8 healthyItems,
        uint8 nutritionScore
    ) internal pure returns (uint256) {
        uint256 points = BASE_POINTS;

        // Health score bonus
        if (healthScore >= MIN_HEALTHY_SCORE) {
            points += uint256(healthScore) - 50;
        }

        // Healthy item ratio bonus
        if (totalItems > 0) {
            uint256 ratio = (uint256(healthyItems) * 100) / uint256(totalItems);
            if      (ratio >= 80) points += 20;
            else if (ratio >= 50) points += 10;
        }

        // Nutrition score bonus/penalty
        if      (nutritionScore >= 80) points += 30;
        else if (nutritionScore >= 50) points += 15;
        else if (nutritionScore >= 30) points += 0;
        else {
            points = points > 20 ? points - 20 : 10;
        }

        return points / POINTS_DIVISOR;
    }

    function _updateAvg(
        uint8 currentAvg,
        uint8 newValue,
        uint8 count
    ) internal pure returns (uint8) {
        if (count <= 1) return newValue;
        uint256 total = (uint256(currentAvg) * (count - 1)) + uint256(newValue);
        return uint8(total / count);
    }

    // ─── View Functions ───────────────────────────────────────────────

    function getUserSummary(address user) external view returns (
        uint256 _totalPoints,
        uint256 _level,
        uint256 _receiptStreak,
        uint256 _checkInStreak,
        uint256 _totalCheckIns,
        uint256 _receiptCount,
        bool    _hasBadge
    ) {
        return (
            totalPoints[user],
            totalPoints[user] / 500,
            streak[user],
            checkInStreak[user],
            totalCheckIns[user],
            receipts[user].length,
            hasBadge[user]
        );
    }

    function getCurrentWeekReport(address user) external view returns (
        uint256 weekPoints,
        uint8   receiptCount,
        uint8   avgHealthScore,
        uint8   avgNutritionScore
    ) {
        uint256 weekNum = block.timestamp / 7 days;
        WeeklyReport storage r = weeklyReports[user][weekNum];
        return (r.totalPoints, r.receiptCount, r.avgHealthScore, r.avgNutritionScore);
    }

    // ─── Admin Functions ─────────────────────────────────────────────

    /// @notice Step 1: Initiate validator transfer
    function transferValidator(address _new) external onlyValidator {
        require(_new != address(0), "Invalid address");
        pendingValidator = _new;
        emit ValidatorTransferInitiated(validator, _new);
    }

    /// @notice Step 2: New validator must accept
    function acceptValidator() external {
        require(msg.sender == pendingValidator, "Not pending validator");
        emit ValidatorTransferAccepted(validator, pendingValidator);
        validator        = pendingValidator;
        pendingValidator = address(0);
    }

    /// @notice Step 1: Initiate devWallet transfer
    function transferDevWallet(address _new) external onlyValidator {
        require(_new != address(0), "Invalid address");
        pendingDevWallet = _new;
        emit DevWalletTransferInitiated(devWallet, _new);
    }

    /// @notice Step 2: New devWallet must accept
    function acceptDevWallet() external {
        require(msg.sender == pendingDevWallet, "Not pending dev wallet");
        emit DevWalletTransferAccepted(devWallet, pendingDevWallet);
        devWallet        = pendingDevWallet;
        pendingDevWallet = address(0);
    }

    /// @notice Update USDC contract address if needed
    function setUSDC(address _newUsdc) external onlyValidator {
        require(_newUsdc != address(0), "Invalid address");
        emit USDCAddressUpdated(address(usdc), _newUsdc);
        usdc = IERC20(_newUsdc);
    }

    /// @notice Update the meal analysis fee (USDC smallest unit, 6 decimals). Zero disables requests.
    function setMealAnalysisFee(uint256 _newFee) external onlyValidator {
        require(_newFee <= 1_000_000, "Fee above 1 USDC");
        emit MealAnalysisFeeUpdated(mealAnalysisFee, _newFee);
        mealAnalysisFee = _newFee;
    }
}
