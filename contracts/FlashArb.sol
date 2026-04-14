// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

interface IFlashLoanSimpleReceiver {
    function executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params) external returns (bool);
}

interface IPool {
    function flashLoanSimple(address receiverAddress, address asset, uint256 amount, bytes calldata params, uint16 referralCode) external;
}

interface IUniswapV3Router {
    struct ExactInputSingleParams {
        address tokenIn; address tokenOut; uint24 fee; address recipient;
        uint256 deadline; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96;
    }
    function exactInputSingle(ExactInputSingleParams calldata params) external returns (uint256 amountOut);
}

interface IUniswapV2Router {
    function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts);
}

contract FlashArb is IFlashLoanSimpleReceiver {
    address public constant AAVE_POOL    = 0x794a61358D6845594F94dc1DB02A252b5b4814aD;
    address public constant UNISWAP_V3   = 0xE592427A0AEce92De3Edee1F18E0157C05861564;
    address public constant SUSHI_ROUTER = 0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506;

    address public constant WETH = 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1;
    address public constant USDC = 0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8;
    address public constant USDT = 0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9;
    address public constant WBTC = 0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f;
    address public constant ARB  = 0x912CE59144191C1204E64559FE8253a0e49E6548;

    // DEX IDs
    uint8 public constant DEX_UNISWAP = 0;
    uint8 public constant DEX_SUSHI   = 1;

    address public immutable owner;

    event ArbExecuted(uint8 buyDex, uint8 sellDex, address tokenIn, address tokenOut, uint256 profit);
    event FundsWithdrawn(address token, uint256 amount);

    constructor() { owner = msg.sender; }
    modifier onlyOwner() { require(msg.sender == owner, "Not owner"); _; }

    function startArb(
        address tokenIn, uint256 amount,
        uint8 buyDex, uint8 sellDex,
        address tokenOut, uint256 minProfit
    ) external onlyOwner {
        IPool(AAVE_POOL).flashLoanSimple(
            address(this), tokenIn, amount,
            abi.encode(buyDex, sellDex, tokenOut, minProfit), 0
        );
    }

    function executeOperation(
        address asset, uint256 amount, uint256 premium,
        address initiator, bytes calldata params
    ) external override returns (bool) {
        require(msg.sender == AAVE_POOL, "Untrusted caller");
        require(initiator == address(this), "Untrusted initiator");

        (uint8 buyDex, uint8 sellDex, address tokenOut, uint256 minProfit) =
            abi.decode(params, (uint8, uint8, address, uint256));

        uint256 amountOwed = amount + premium;

        // Buy: swap tokenIn → tokenOut on buyDex
        uint256 received = _swap(buyDex, asset, tokenOut, amount);
        // Sell: swap tokenOut → tokenIn on sellDex
        _swap(sellDex, tokenOut, asset, received);

        uint256 balanceAfter = IERC20(asset).balanceOf(address(this));
        require(balanceAfter >= amountOwed, "Insufficient to repay");

        uint256 profit = balanceAfter - amountOwed;
        require(profit >= minProfit, "Profit below threshold");

        IERC20(asset).approve(AAVE_POOL, amountOwed);
        emit ArbExecuted(buyDex, sellDex, asset, tokenOut, profit);
        return true;
    }

    function _swap(uint8 dex, address tokenIn, address tokenOut, uint256 amountIn) internal returns (uint256) {
        if (dex == DEX_UNISWAP) return _swapUniV3(tokenIn, tokenOut, amountIn);
        if (dex == DEX_SUSHI)   return _swapSushi(tokenIn, tokenOut, amountIn);
        revert("Unknown DEX");
    }

    function _swapUniV3(address tokenIn, address tokenOut, uint256 amountIn) internal returns (uint256) {
        IERC20(tokenIn).approve(UNISWAP_V3, amountIn);
        uint24 fee = (tokenOut == USDC || tokenOut == USDT) ? 500 : 3000;
        return IUniswapV3Router(UNISWAP_V3).exactInputSingle(
            IUniswapV3Router.ExactInputSingleParams({
                tokenIn: tokenIn, tokenOut: tokenOut, fee: fee,
                recipient: address(this), deadline: block.timestamp + 60,
                amountIn: amountIn, amountOutMinimum: 0, sqrtPriceLimitX96: 0
            })
        );
    }

    function _swapSushi(address tokenIn, address tokenOut, uint256 amountIn) internal returns (uint256) {
        IERC20(tokenIn).approve(SUSHI_ROUTER, amountIn);
        address[] memory path = new address[](2);
        path[0] = tokenIn; path[1] = tokenOut;
        uint256[] memory amounts = IUniswapV2Router(SUSHI_ROUTER).swapExactTokensForTokens(
            amountIn, 0, path, address(this), block.timestamp + 60
        );
        return amounts[amounts.length - 1];
    }

    function withdrawToken(address token) external onlyOwner {
        uint256 bal = IERC20(token).balanceOf(address(this));
        require(bal > 0, "Nothing to withdraw");
        IERC20(token).transfer(owner, bal);
        emit FundsWithdrawn(token, bal);
    }

    function withdrawETH() external onlyOwner {
        uint256 bal = address(this).balance;
        require(bal > 0, "Nothing to withdraw");
        payable(owner).transfer(bal);
    }

    receive() external payable {}
}
